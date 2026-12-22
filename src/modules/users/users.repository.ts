import { eq } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { users } from '../../db/schema';

/** Port: maps a sign-in subject to our own user id, creating the user the first time. */
export type UsersRepository = { idFor(subject: string): Promise<string> };

export function usersRepository(db: Database): UsersRepository {
  const find = async (subject: string) =>
    (await db.select({ id: users.id }).from(users).where(eq(users.authSubject, subject)))[0]?.id;

  return {
    async idFor(subject) {
      const existing = await find(subject);
      if (existing) return existing;
      // Two first requests can race. The unique constraint picks one; the other reads its row.
      const [created] = await db
        .insert(users)
        .values({ authSubject: subject })
        .onConflictDoNothing({ target: users.authSubject })
        .returning({ id: users.id });
      const id = created?.id ?? (await find(subject));
      if (!id) throw new Error('The user row was neither created nor found');
      return id;
    },
  };
}
