/**
 * One environment's corner of the shared Postgres server. Staging and production live side by side, and no
 * login of one can open the other's database.
 */
export type Corner = {
  database: string;
  /** Owns the tables and changes them. Only migrations use it. */
  owner: string;
  /** What the API uses. It reads and writes rows, and can't change or drop a table. */
  app: string;
  /** For people, in a database client. It sees everything and can't change anything. */
  reader: string;
};

export type Passwords = { owner: string; app: string; reader: string };

export function cornerOf(project: string, environment: string): Corner {
  // Short enough that Postgres, which cuts names at 63 characters, never turns two of them into one.
  for (const part of [project, environment]) {
    if (!/^[a-z][a-z0-9]{0,24}$/.test(part)) {
      throw new Error(`"${part}" can't name a database: use up to 25 lowercase letters and digits.`);
    }
  }
  const database = `${project}_${environment}`;
  return { database, owner: `${database}_owner`, app: `${database}_app`, reader: `${database}_reader` };
}
