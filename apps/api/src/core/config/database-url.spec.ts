import { describe, expect, it } from 'vitest';

import { withDatabase } from './database-url';

describe('withDatabase', () => {
  const url =
    'postgresql://edms_app:p%40ss@db.example:5432/edms_main?sslmode=require&schema=public';

  it('changes only the database name', () => {
    expect(withDatabase(url, 'edms_directory')).toBe(
      'postgresql://edms_app:p%40ss@db.example:5432/edms_directory?sslmode=require&schema=public',
    );
  });

  it('keeps the {slug} placeholder unencoded', () => {
    expect(withDatabase(url, 'edms_cloud_{slug}')).toBe(
      'postgresql://edms_app:p%40ss@db.example:5432/edms_cloud_{slug}?sslmode=require&schema=public',
    );
  });

  it('adds a database to a URL that has none', () => {
    expect(withDatabase('postgres://u:p@h', 'postgres')).toBe('postgres://u:p@h/postgres');
  });

  it('refuses anything that is not a database name or a PostgreSQL URL', () => {
    expect(() => withDatabase(url, 'a/b')).toThrow();
    expect(() => withDatabase(url, '')).toThrow();
    expect(() => withDatabase('https://h/x', 'edms_x')).toThrow();
  });
});
