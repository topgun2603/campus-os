# Sample files

Files to try an import against, and to show what the console expects. Nothing
here is loaded by the product — the import dialog builds its own template from
the school's real classes. These are for a person, not for code.

## `students-import-sample.csv`

Ten students for `Import from a spreadsheet` on the Students screen.

It needs `Grade 6` and `Grade 7` to exist, each with sections `A` and `B`, at
the campus you are importing into. Create those in **Academic settings** first,
or change the Class and Section columns to names your school already uses. If
they do not match, the import refuses and names each row it could not place —
nothing is written.

Five things in it are deliberate, because they are the shapes that break a
naive importer:

| What | Why it is in the file |
| --- | --- |
| `"Iyer, Rohan"` | A comma inside a quoted name is part of the name, not a new column. Split on every comma and one student becomes two. |
| `2014-06-12` | Dates are `YYYY-MM-DD`. Anything else is refused rather than guessed: `06/07/2014` is the sixth of July here and the seventh of June to a spreadsheet exported with an American locale, and nothing in the file says which. |
| `Blood Group` | A column the product has no field for. It is ignored, not an error — a school's own export always carries columns we never asked for. |
| `Student Name`, `Date of Birth` | Headings are matched loosely. `Adm No`, `admission_number` and `ADMISSION NO.` all find the same field, so nobody has to rename their columns to ours. |
| No `Campus` column | A class belongs to a campus, so naming the class settles it. Only a row with no class at all has to say which campus, and only at a school that has more than one. |

## Students who are not placed yet

Leave Class and Section blank. A student can be admitted before anyone decides
where they sit — that is what a nullable `section_id` is for.

At a school with **more than one campus** those rows need a `Campus` column,
because nothing else says which campus the child is admitted to and every
student record must name one. The first draft of this sample had two such rows
and would not import at Greenwood for exactly that reason, which is why every
row here now carries a class.

```csv
Admission No,Student Name,Campus,Class,Section
ADM-2026-011,Sana Qureshi,Anna Nagar Campus,,
```

### What it does not cover

`.xlsx` is not read. Use **File → Save As → CSV** in Excel. A reader for it
would add a few hundred kilobytes to the console for a format every spreadsheet
can already export out of.

Guardians and photographs are not part of an import. They are added per record
afterwards, because a guardian is a person who may already exist and be
attached to three children, and a photograph is a file rather than a cell.
