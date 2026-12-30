import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { getConfig } from './config.ts';

/**
 * Errata's own tables. Better Auth creates and migrates its tables (user, session, passkey,
 * oauthClient, ...) itself at startup. Add new steps to the end; never edit an old one.
 */
const migrations = [
	`
	create table project (
		id text primary key,
		name text not null,
		created_by text not null,
		created_at integer not null
	);
	create table device (
		id text primary key,
		project_id text not null references project on delete cascade,
		name text not null,
		token_hash text not null unique,
		created_by text not null,
		created_at integer not null,
		last_seen_at integer,
		revoked_at integer
	);
	create table note (
		id integer primary key autoincrement,
		uid text not null unique,
		project_id text not null references project on delete cascade,
		device_id text references device on delete set null,
		kind text not null,
		status text not null default 'open',
		body text not null,
		created_by text not null,
		via text,
		created_at integer not null,
		received_at integer not null,
		context text not null
	);
	create index note_project on note (project_id, status);
	create table comment (
		id text primary key,
		note_id integer not null references note on delete cascade,
		body text not null,
		created_by text not null,
		via text,
		created_at integer not null
	);
	create index comment_note on comment (note_id);
	create table status_change (
		id integer primary key,
		note_id integer not null references note on delete cascade,
		from_status text not null,
		to_status text not null,
		created_by text not null,
		via text,
		created_at integer not null
	);
	create index status_change_note on status_change (note_id);
	create table attachment (
		id text primary key,
		note_id integer not null references note on delete cascade,
		comment_id text references comment on delete cascade,
		storage_key text not null unique,
		shared integer not null default 0,
		is_text integer not null default 0,
		name text not null,
		type text not null,
		size integer not null,
		created_by text not null,
		created_at integer not null,
		uploaded_at integer
	);
	create index attachment_comment on attachment (comment_id);
	create index attachment_note on attachment (note_id);
	create table user_token (
		id text primary key,
		user_id text not null,
		name text not null,
		token_hash text not null unique,
		projects text,
		can_write integer not null,
		created_at integer not null,
		last_used_at integer
	);
	create table link (
		id text primary key,
		kind text not null,
		token_hash text not null unique,
		user_id text,
		created_by text,
		created_at integer not null,
		expires_at integer,
		used_at integer
	);
	`
];

let database: DatabaseSync | undefined;

export function db(): DatabaseSync {
	if (database) return database;
	const { data_dir } = getConfig();
	mkdirSync(join(data_dir, 'attachments'), { recursive: true });
	database = new DatabaseSync(join(data_dir, 'errata.db'));
	database.exec('pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 5000;');
	const { user_version } = database.prepare('pragma user_version').get() as {
		user_version: number;
	};
	for (let version = user_version; version < migrations.length; version++) {
		transaction(() => {
			database!.exec(migrations[version]);
			database!.exec(`pragma user_version = ${version + 1}`);
		});
	}
	return database;
}

export function all<T>(sql: string, ...params: SQLInputValue[]): T[] {
	return db()
		.prepare(sql)
		.all(...params) as T[];
}

export function get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
	return db()
		.prepare(sql)
		.get(...params) as T | undefined;
}

export function run(sql: string, ...params: SQLInputValue[]): number {
	return Number(
		db()
			.prepare(sql)
			.run(...params).changes
	);
}

export function transaction<T>(fn: () => T): T {
	db().exec('begin immediate');
	try {
		const result = fn();
		db().exec('commit');
		return result;
	} catch (error) {
		db().exec('rollback');
		throw error;
	}
}
