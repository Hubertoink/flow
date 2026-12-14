import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { date, fail, id, parse } from './model.mjs';
import { getMember } from './database.mjs';
import { canViewPerson } from './policy.mjs';

const block = z
  .object({
    id: z.uuid(),
    date,
    start: z.number().int().min(0).max(1439).nullable(),
    len: z.number().int().min(15).max(960).multipleOf(15)
  })
  .strict()
  .refine((b) => b.start === null || b.start + b.len <= 1440);
const blocks = z
  .array(block)
  .max(512)
  .refine(
    (rows) =>
      new Set(rows.map((b) => b.id)).size === rows.length &&
      new Set(rows.map((b) => b.date + '/' + b.start)).size === rows.length
  );
const fields = {
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[^\x00-\x1f]*$/),
  due: z.union([date, z.literal('')])
};
const base = { as: id, id: z.uuid(), version: z.number().int().positive() };
const command = z.discriminatedUnion('action', [
  z.object({ as: id, action: z.literal('create'), shared: z.boolean(), ...fields }).strict(),
  z.object({ ...base, action: z.literal('edit'), ...fields }).strict(),
  z.object({ ...base, action: z.literal('plan'), blocks }).strict(),
  z.object({ ...base, action: z.literal('finish'), done: z.boolean() }).strict(),
  ...['claim', 'release', 'delete'].map((action) => z.object({ ...base, action: z.literal(action) }).strict())
]);

// Owner-only planning data never leaves PostgreSQL for other members.
export async function readTodos(db, userId) {
  const member = await getMember(db, userId);
  const { rows } = await db.query(
    `SELECT t.id,t.title AS name,coalesce(to_char(t.due,'YYYY-MM-DD'),'') AS due,
    t.shared,t.done,t.version,coalesce(t.author_id=$1,false) AS author,coalesce(t.owner_id=$1,false) AS mine,
    CASE WHEN t.owner_id=$1 THEN t.blocks ELSE '[]'::jsonb END AS blocks,
    m.person_id AS owner,u.name AS "ownerName",t.owner_id IS NOT NULL AS assigned
    FROM flow_todos t LEFT JOIN flow_members m ON m.user_id=t.owner_id LEFT JOIN "user" u ON u.id=t.owner_id
    WHERE t.shared OR t.owner_id=$1 ORDER BY t.created_at DESC,t.id`,
    [userId]
  );
  for (const row of rows) {
    if (row.owner && !canViewPerson(member, row.owner)) {
      row.owner = null;
      row.ownerName = 'Teammitglied';
    }
    if (!row.owner && row.assigned) row.owner = true; // No visible planning profile.
    delete row.assigned;
  }
  return { userId, items: rows };
}

// Called inside the same workspace transaction as account changes.
export async function changeTodo(db, userId, body) {
  const c = parse(command, body);
  await getMember(db, userId);
  if (c.as !== userId) fail(403, 'Das angemeldete Konto hat sich geändert. Bitte neu laden.');
  if (c.action === 'create') {
    await db.query('INSERT INTO flow_todos(id,title,due,shared,author_id,owner_id) VALUES($1,$2,$3,$4,$5,$6)', [
      randomUUID(),
      c.name,
      c.due || null,
      c.shared,
      userId,
      c.shared ? null : userId
    ]);
  } else {
    const t = (
      await db.query('SELECT * FROM flow_todos WHERE id=$1 AND (shared OR owner_id=$2) FOR UPDATE', [c.id, userId])
    ).rows[0];
    if (!t) fail(404, 'Das To-do ist nicht verfügbar.');
    if (t.version !== c.version) fail(409, 'Dieses To-do wurde inzwischen geändert. Bitte prüfe den aktuellen Stand.');
    const mine = t.owner_id === userId,
      free = t.shared && !t.owner_id && !t.done;
    const update = (set, args = []) =>
      db.query('UPDATE flow_todos SET version=version+1,' + set + ' WHERE id=$1', [c.id, ...args]);
    const deny = () => fail(403, 'Du darfst dieses To-do nicht ändern.');
    switch (c.action) {
      case 'claim':
        if (!free) fail(409, 'Das To-do ist nicht mehr frei.');
        await update('owner_id=$2', [userId]);
        break;
      case 'release':
        if (!mine || !t.shared || t.done) deny();
        await update("owner_id=NULL,blocks='[]'");
        break;
      case 'edit':
        if (!mine && !(free && t.author_id === userId)) deny();
        await update('title=$2,due=$3', [c.name, c.due || null]);
        break;
      case 'delete':
        if (t.author_id !== userId || (t.shared && !free)) deny();
        await db.query('DELETE FROM flow_todos WHERE id=$1', [c.id]);
        break;
      case 'plan':
        if (!mine || t.done) deny();
        await update('blocks=$2', [JSON.stringify(c.blocks)]);
        break;
      case 'finish':
        if (!mine) deny();
        await update('done=$2', [c.done]);
        break;
    }
  }
  return readTodos(db, userId);
}

export async function detachTodos(db, userId, deleting = false) {
  if (deleting) await db.query('DELETE FROM flow_todos WHERE NOT shared AND owner_id=$1', [userId]);
  await db.query(
    `UPDATE flow_todos SET owner_id=NULL,blocks='[]',version=version+1
    WHERE shared AND owner_id=$1 AND (NOT done OR $2)`,
    [userId, deleting]
  );
}
