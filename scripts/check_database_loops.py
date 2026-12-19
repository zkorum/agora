"""Advisory scan for repeated SQLAlchemy reads in service source."""

import ast
from pathlib import Path


def is_read(call: ast.Call) -> bool:
    if (
        isinstance(call.func, ast.Attribute)
        and call.func.attr in {"get", "get_one"}
        and isinstance(call.func.value, ast.Name)
        and call.func.value.id == "session"
    ):
        return not any(keyword.arg == "with_for_update" for keyword in call.keywords)
    if (
        not isinstance(call.func, ast.Attribute)
        or call.func.attr not in {"execute", "scalar", "scalars"}
        or not call.args
    ):
        return False
    query = call.args[0]
    while isinstance(query, ast.Call) and isinstance(query.func, ast.Attribute):
        if query.func.attr == "with_for_update":
            return False
        query = query.func.value
    if not (
        isinstance(query, ast.Call)
        and isinstance(query.func, ast.Name)
        and query.func.id == "select"
    ):
        return False
    # Advisory lock acquisition can require a stable order across workers.
    return not any(
        isinstance(arg, ast.Call)
        and isinstance(arg.func, ast.Attribute)
        and arg.func.attr in {"pg_try_advisory_xact_lock", "pg_advisory_xact_lock"}
        for arg in query.args
    )


def is_batch(iterable: ast.expr) -> bool:
    if not isinstance(iterable, ast.Call):
        return False
    func = iterable.func
    return (isinstance(func, ast.Name) and func.id == "batched") or (
        isinstance(func, ast.Attribute) and func.attr == "partitions"
    )


def repeated_reads(tree: ast.AST, *, in_loop: bool = False):
    if isinstance(tree, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
        in_loop = False
    if isinstance(tree, (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
        for generator in tree.generators:
            yield from repeated_reads(generator.iter, in_loop=in_loop)
            in_loop = in_loop or not is_batch(generator.iter)
            for condition in generator.ifs:
                yield from repeated_reads(condition, in_loop=in_loop)
        if isinstance(tree, ast.DictComp):
            yield from repeated_reads(tree.key, in_loop=in_loop)
            yield from repeated_reads(tree.value, in_loop=in_loop)
        else:
            yield from repeated_reads(tree.elt, in_loop=in_loop)
        return
    if isinstance(tree, (ast.For, ast.AsyncFor)):
        yield from repeated_reads(tree.iter, in_loop=in_loop)
        batch = is_batch(tree.iter)
        for statement in tree.body:
            yield from repeated_reads(statement, in_loop=in_loop or not batch)
        for statement in tree.orelse:
            yield from repeated_reads(statement, in_loop=in_loop)
        return
    if (
        isinstance(tree, ast.If)
        and ast.unparse(tree.test) == "session.get_bind().dialect.name == 'sqlite'"
    ):
        # The SQLite test fallback emulates production bulk upserts row by row.
        for statement in tree.orelse:
            yield from repeated_reads(statement, in_loop=in_loop)
        return
    if in_loop and isinstance(tree, ast.Call) and is_read(tree):
        yield tree.lineno
    for child in ast.iter_child_nodes(tree):
        yield from repeated_reads(child, in_loop=in_loop)


if __name__ == "__main__":
    files = [
        path
        for path in sorted(Path("services").glob("*/src/**/*.py"))
        if not path.name.startswith("generated_")
        and "generated" not in path.parts
        and path.parts[1] != "agora"
    ]
    if not files:
        raise SystemExit("No Python service source found")
    for path in files:
        for line in repeated_reads(ast.parse(path.read_text(), filename=str(path))):
            print(f"{path}:{line}  Warning: check for a database read per item.")
    print(f"Checked {len(files)} Python service files for repeated reads.")
