import ast
import unittest

from check_database_loops import repeated_reads


class DatabaseLoopsTest(unittest.TestCase):
    def test_checks_comprehensions_without_counting_the_initial_query(self):
        source = """
items = [session.get(Item, row.id) for row in session.scalars(select(Source))]
by_id = {key: session.get_one(Item, key) for key in ids if cache.get(key)}
all_rows = [row for source in sources for row in session.scalars(select(Item))]
pages = [row for page in batched(ids, 100)
         for row in session.scalars(select(Item).where(Item.id.in_(page)))]
"""
        self.assertEqual(list(repeated_reads(ast.parse(source))), [2, 3, 4])

    def test_checks_loop_bodies_but_skips_partitions_and_locks(self):
        source = """
for row in session.execute(select(Source)):
    session.scalar(select(Item.id).where(Item.id == row.id))
    session.execute(select(Item).with_for_update())
    def later():
        session.execute(select(Item))
for batch in batched(ids, 1000):
    session.scalars(select(Item).where(Item.id.in_(batch)))
    for item in batch:
        session.execute(select(Answer).where(Answer.item_id == item.id))
if session.get_bind().dialect.name == "sqlite":
    for row in rows:
        session.scalar(select(Item.id))
else:
    for row in rows:
        session.scalar(select(Item.id))
for row in rows:
    for batch in batched(row.ids, 1000):
        session.scalars(select(Item).where(Item.id.in_(batch)))
"""
        self.assertEqual(list(repeated_reads(ast.parse(source))), [3, 10, 16, 19])


if __name__ == "__main__":
    unittest.main()
