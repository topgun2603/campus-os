"""The AI gateway: models propose into ai_proposal, and that is all they do.

A model's output is written to one table, with its evidence, by a database
role that can write nothing else (migration 0055). A person decides it later,
through the API, under that person's permissions. There is no route here that
decides, and no grant that would let one.
"""

__version__ = "0.1.0"
