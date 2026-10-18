import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { DEFAULT_LISTS } from './lookup.defaults';
import type { CreateLookupList, LookupList, LookupOption, UpsertOption } from './settings.dto';

interface ListRow {
  id: string;
  key: string;
  name: string;
  description: string | null;
  system: boolean;
}

interface OptionRow {
  id: string;
  list_id: string;
  value: string;
  label: string;
  ordinal: number;
  active: boolean;
}

/**
 * The lists a school picks from, and the screen that edits them.
 *
 * Reference data, not application state - see the head of 0026 for the
 * distinction and why only one of the two is editable here.
 */
@Injectable()
export class SettingsService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Every list with its options.
   *
   * Two queries and a join in memory rather than one query with an aggregate.
   * A school has a dozen lists of a dozen options; the aggregate would be
   * harder to read for no measurable gain, and this shape is what the screen
   * wants anyway.
   */
  async lists(tenantId: string, includeRetired = false): Promise<LookupList[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const lists = await client.query<ListRow>(
        `SELECT id, key, name, description, system
           FROM lookup_list ORDER BY system DESC, name`,
      );

      const options = await client.query<OptionRow>(
        `SELECT id, list_id, value, label, ordinal, active
           FROM lookup_option
          ${includeRetired ? '' : 'WHERE active'}
          ORDER BY ordinal, label`,
      );

      const byList = new Map<string, LookupOption[]>();
      for (const row of options.rows) {
        const list = byList.get(row.list_id) ?? [];
        list.push({
          id: row.id,
          value: row.value,
          label: row.label,
          ordinal: row.ordinal,
          active: row.active,
        });
        byList.set(row.list_id, list);
      }

      return lists.rows.map((row) => ({
        id: row.id,
        key: row.key,
        name: row.name,
        description: row.description,
        system: row.system,
        options: byList.get(row.id) ?? [],
      }));
    });
  }

  /**
   * One list by the key the application knows it by.
   *
   * This is what every dropdown in the console calls. Retired options are left
   * out: the form offers what a school still uses, while a record already
   * holding a retired value keeps it.
   */
  async byKey(tenantId: string, key: string): Promise<LookupList> {
    const all = await this.lists(tenantId);
    const list = all.find((l) => l.key === key);
    if (!list) throw new NotFoundException(`No list called ${key}.`);
    return list;
  }

  /**
   * Gives a school the lists it has not got.
   *
   * Idempotent, and it never touches a list that already exists - a school that
   * has relabelled Gender or retired an option must not have that undone by a
   * deploy that adds a new default elsewhere. Run on seed, and safe to run
   * again whenever DEFAULT_LISTS grows.
   */
  async installDefaults(tenantId: string): Promise<{ lists: number; options: number }> {
    return this.db.mutateAsTenant(
      { tenantId, actorLabel: 'Settings defaults' },
      async (client, audit) => {
        let lists = 0;
        let options = 0;

        for (const seed of DEFAULT_LISTS) {
          const inserted = await client.query<{ id: string }>(
            `INSERT INTO lookup_list (tenant_id, key, name, description, system)
             VALUES (app_current_tenant_id(), $1, $2, $3, true)
             ON CONFLICT (tenant_id, key) DO NOTHING
             RETURNING id`,
            [seed.key, seed.name, seed.description],
          );

          const listId = inserted.rows[0]?.id;
          // Already there, and therefore already the school's own. Leave it.
          if (!listId) continue;
          lists += 1;

          for (const [index, option] of seed.options.entries()) {
            await client.query(
              `INSERT INTO lookup_option (tenant_id, list_id, value, label, ordinal)
               VALUES (app_current_tenant_id(), $1, $2, $3, $4)`,
              [listId, option.value, option.label, index],
            );
            options += 1;
          }
        }

        audit({
          action: 'settings.defaults_installed',
          entityType: 'lookup_list',
          entityId: tenantId,
          after: { lists, options },
        });

        return { lists, options };
      },
    );
  }

  async createList(tenantId: string, body: CreateLookupList): Promise<LookupList> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO lookup_list (tenant_id, key, name, description, system)
         VALUES (app_current_tenant_id(), $1, $2, $3, false)
         RETURNING id`,
        [body.key, body.name, body.description ?? null],
      ).catch((error: unknown) => {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(`A list called ${body.key} already exists.`);
        }
        throw error;
      });

      audit({
        action: 'settings.list_created',
        entityType: 'lookup_list',
        entityId: rows[0]!.id,
        after: { key: body.key, name: body.name },
      });
    });

    return this.byKey(tenantId, body.key);
  }

  /**
   * Replaces a list's options with what the screen is holding.
   *
   * The whole list in one transaction, so a half-saved list is not a state
   * anybody can reach. An option the body does not mention is RETIRED rather
   * than deleted: records hold these values, and `lookup_option` is referenced
   * by data rather than by a foreign key precisely so that tidying a list
   * cannot orphan a student's category. Deleting would make "OBC" render as
   * nothing on every record that held it.
   */
  async replaceOptions(
    tenantId: string,
    key: string,
    options: UpsertOption[],
  ): Promise<LookupList> {
    const list = await this.listRow(tenantId, key);

    await this.db.mutate(async (client, audit) => {
      const before = await client.query<{ id: string }>(
        'SELECT id FROM lookup_option WHERE list_id = $1',
        [list.id],
      );
      const existing = new Set(before.rows.map((r) => r.id));
      const kept = new Set<string>();

      for (const [index, option] of options.entries()) {
        const ordinal = option.ordinal ?? index;
        const active = option.active ?? true;

        if (option.id && existing.has(option.id)) {
          await client.query(
            `UPDATE lookup_option
                SET value = $2, label = $3, ordinal = $4, active = $5
              WHERE id = $1`,
            [option.id, option.value, option.label, ordinal, active],
          );
          kept.add(option.id);
        } else {
          const { rows } = await client.query<{ id: string }>(
            `INSERT INTO lookup_option (tenant_id, list_id, value, label, ordinal, active)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
             RETURNING id`,
            [list.id, option.value, option.label, ordinal, active],
          ).catch((error: unknown) => {
            if ((error as { code?: string }).code === '23505') {
              throw new ConflictException(`This list already has an option called ${option.value}.`);
            }
            throw error;
          });
          kept.add(rows[0]!.id);
        }
      }

      const retired = [...existing].filter((id) => !kept.has(id));
      if (retired.length) {
        await client.query('UPDATE lookup_option SET active = false WHERE id = ANY($1::uuid[])', [
          retired,
        ]);
      }

      audit({
        action: 'settings.options_replaced',
        entityType: 'lookup_list',
        entityId: list.id,
        before: { options: existing.size },
        after: { key, options: options.length, retired: retired.length },
      });
    });

    return this.byKey(tenantId, key);
  }

  /**
   * Removes one option for good.
   *
   * Retiring is the ordinary way to take an option out of a dropdown, and it
   * is what `replaceOptions` does to anything left out of a save: the option
   * stops being offered and every record that holds its value keeps reading
   * correctly. This is the other thing - for a row typed by mistake, or one
   * that was never used - and it is genuinely irreversible.
   *
   * What it cannot do is tell you whether the value is in use. Records point
   * at these by VALUE and not by foreign key - `student.gender` holds 'male',
   * not an id - which is deliberate: it is what lets a school rename an option
   * without rewriting every row that holds it. The cost of that choice is
   * exactly here, so the caller is told plainly rather than reassured.
   */
  async deleteOption(tenantId: string, key: string, optionId: string): Promise<LookupList> {
    const list = await this.listRow(tenantId, key);

    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ value: string; label: string }>(
        'SELECT value, label FROM lookup_option WHERE id = $1 AND list_id = $2',
        [optionId, list.id],
      );
      const option = rows[0];
      // Zero rows is the answer for another school's option as well as for one
      // that does not exist, and the two must look the same from outside.
      if (!option) throw new NotFoundException('No such option in this list.');

      await client.query('DELETE FROM lookup_option WHERE id = $1', [optionId]);

      audit({
        action: 'settings.option_deleted',
        entityType: 'lookup_list',
        entityId: list.id,
        // The value is recorded because it is the only thing left of it: a
        // record still holding this value is now unexplainable without the
        // trail, and "which option was 'obc' again" is a question somebody
        // will eventually ask.
        before: { key, value: option.value, label: option.label },
      });
    });

    return this.byKey(tenantId, key);
  }

  /** Deletes a school's own list. A system list is refused: screens name it. */
  async deleteList(tenantId: string, key: string): Promise<void> {
    const list = await this.listRow(tenantId, key);
    if (list.system) {
      throw new ConflictException(
        'This list is part of the product and a screen asks for it by name. Retire its options instead.',
      );
    }

    await this.db.mutate(async (client, audit) => {
      await client.query('DELETE FROM lookup_list WHERE id = $1', [list.id]);
      audit({
        action: 'settings.list_deleted',
        entityType: 'lookup_list',
        entityId: list.id,
        before: { key, name: list.name },
      });
    });
  }

  private async listRow(tenantId: string, key: string): Promise<ListRow> {
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<ListRow>(
        'SELECT id, key, name, description, system FROM lookup_list WHERE key = $1',
        [key],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException(`No list called ${key}.`);
    return row;
  }
}
