import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as xml
from pathlib import Path
from urllib.parse import urlencode

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

BUCKET = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/"
CACHE = Path(os.environ.get("GEOGRAPHY_CACHE_DIR", "../../.local/geography"))


def listing(prefix):
    query = urlencode({"list-type": "2", "prefix": prefix, "delimiter": "/"})
    result = xml.fromstring(
        subprocess.check_output(
            ["curl", "-fsS", "--retry", "2", "--max-time", "60", BUCKET + "?" + query]
        )
    )
    if result.findtext("{*}IsTruncated") != "false":
        raise ValueError("Incomplete Overture listing")
    return result


def download(key, size):
    path = CACHE / key
    if path.exists() and path.stat().st_size == size:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent) as temp:
        subprocess.run(
            ["curl", "-fsS", "--retry", "2", "--max-time", "1200", BUCKET + key],
            stdout=temp,
            check=True,
        )
        if os.fstat(temp.fileno()).st_size != size:
            raise ValueError("Incomplete Overture download")
        os.link(temp.name, path)
    return path


def divisions():
    release = os.environ.get("GEOGRAPHY_RELEASE") or max(
        match[1]
        for node in listing("release/").findall("{*}CommonPrefixes")
        if (
            match := re.fullmatch(
                r"release/(\d{4}-\d\d-\d\d\.\d+)/", node.findtext("{*}Prefix")
            )
        )
    )
    if not re.fullmatch(r"\d{4}-\d\d-\d\d\.\d+", release):
        raise ValueError("Invalid Overture release")
    print(f"Overture Maps Divisions {release}", file=sys.stderr)
    prefix = f"release/{release}/theme=divisions/type=division/"
    paths = []
    for node in listing(prefix).findall("{*}Contents"):
        key = node.findtext("{*}Key")
        if re.fullmatch(re.escape(prefix) + r"part-[\w.-]+\.parquet", key):
            paths.append(download(key, int(node.findtext("{*}Size"))))
    if not paths:
        raise ValueError("Missing Overture division files")
    files = []
    for path in paths:
        with path.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        files.append(
            {"url": BUCKET + path.relative_to(CACHE).as_posix(), "sha256": digest}
        )
    print(
        json.dumps(
            {
                "release": release,
                "files": files,
                "python": sys.version.split()[0],
                "pyarrow": pa.__version__,
            }
        )
    )
    return paths


def candidates():
    columns = [
        "id",
        "country",
        "region",
        "subtype",
        "class",
        "names.primary",
        "names.common",
        "hierarchies.list.element.list.element.division_id",
        "hierarchies.list.element.list.element.subtype",
    ]
    administrative = pa.array(
        ["country", "dependency", "region", "county", "localadmin"]
    )
    local_countries = pa.array(["FR", "IT", "BR", "AT", "CZ", "JP", "KG", "CA", "DE"])
    for path in divisions():
        with pq.ParquetFile(path) as source:
            for batch in source.iter_batches(batch_size=16384, columns=columns):
                subtype = batch.column("subtype")
                include = pc.or_(
                    pc.is_in(subtype, value_set=administrative),
                    pc.and_(
                        pc.equal(subtype, "locality"),
                        pc.or_(
                            pc.is_in(
                                batch.column("country"), value_set=local_countries
                            ),
                            pc.is_in(
                                batch.column("region"), value_set=pa.array(["US-DC"])
                            ),
                        ),
                    ),
                )
                yield from batch.filter(include).to_pylist(maps_as_pydicts="strict")


def main():
    japanese_counties = []
    aliases = {}
    for feature in candidates():
        country = feature["country"]
        subtype = feature["subtype"]
        if not country:
            continue
        path = feature["hierarchies"][0]
        native = feature["names"]["primary"]
        names = feature["names"]["common"]
        if subtype == "locality":
            if country == "JP":
                if feature["class"] in {"city", "town", "village"} and names:
                    key = (path[-2]["division_id"], names.get("en"))
                    aliases[key] = None if key in aliases else native
                continue
            if country in {"KG", "CA", "DE"}:
                if feature["class"] not in {"city", "town", "village", "hamlet"}:
                    continue
            elif country == "US":
                if feature["class"] != "city":
                    continue
            elif country == "CZ":
                if feature["class"] != "city" or path[-2]["subtype"] != "region":
                    continue
            elif any(parent["subtype"] == "locality" for parent in path[:-1]):
                continue
        row = (
            feature["id"],
            country,
            subtype,
            native,
            names,
            [p["division_id"] for p in path],
        )
        if country == "JP" and subtype == "county":
            japanese_counties.append(row)
        else:
            print(json.dumps(row, ensure_ascii=False))
    for code, country, subtype, native, names, path in japanese_counties:
        if alias := aliases.get((code, native)):
            names = {"ja": alias, **(names or {})}
        print(
            json.dumps(
                (code, country, subtype, native, names, path), ensure_ascii=False
            )
        )


if __name__ == "__main__":
    main()
