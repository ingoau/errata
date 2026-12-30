import { error } from '@sveltejs/kit';
import type { Device, Project } from '#lib/objects.ts';
import { canSeeProject, type Actor } from './actor.ts';
import { deleteFiles } from './attachments.ts';
import { getConfig } from './config.ts';
import { all, get, run } from './db.ts';
import { hash, newId, newToken } from './secrets.ts';

type ProjectRow = Omit<Project, 'mine'> & { creatorId: string };

const selectProject = `
	select p.id, p.name, p.created_at createdAt, p.created_by creatorId, u.name createdBy,
		(select count(*) from note n where n.project_id = p.id and n.status != 'done') openNotes
	from project p join user u on u.id = p.created_by`;

const toProject = ({ creatorId, ...row }: ProjectRow, actor: Actor): Project => ({
	...row,
	mine: creatorId === actor.user.id
});

export function listProjects(actor: Actor): Project[] {
	return all<ProjectRow>(`${selectProject} order by p.name collate nocase`)
		.filter((row) => canSeeProject(actor, row.id))
		.map((row) => toProject(row, actor));
}

export function getProject(actor: Actor, id: string): Project {
	const row = get<ProjectRow>(`${selectProject} where p.id = ?`, id);
	if (!row || !canSeeProject(actor, id)) error(404, 'Project not found');
	return toProject(row, actor);
}

export function createProject(actor: Actor, name: string): Project {
	// A token limited to some projects would not be able to see the one it just made.
	if (actor.projects) error(403, 'This token can only access selected projects');
	const id = newId();
	run(
		'insert into project (id, name, created_by, created_at) values (?, ?, ?, ?)',
		id,
		name,
		actor.user.id,
		Date.now()
	);
	return getProject(actor, id);
}

export async function deleteProject(actor: Actor, id: string) {
	getProject(actor, id);
	const files = all<{ id: string }>(
		`select a.storage_key id from attachment a join note n on n.id = a.note_id where n.project_id = ?`,
		id
	);
	run('delete from project where id = ?', id);
	await deleteFiles(files.map((file) => file.id));
}

type DeviceRow = Omit<Device, 'mine'> & { creatorId: string };

const selectDevice = `
	select d.id, d.project_id projectId, d.name, d.created_at createdAt, d.last_seen_at lastSeenAt,
		d.created_by creatorId, u.name createdBy
	from device d join user u on u.id = d.created_by
	where d.revoked_at is null`;

const toDevice = ({ creatorId, ...row }: DeviceRow, actor: Actor): Device => ({
	...row,
	mine: creatorId === actor.user.id
});

export function listDevices(actor: Actor, projectId: string): Device[] {
	getProject(actor, projectId);
	return all<DeviceRow>(
		`${selectDevice} and d.project_id = ? order by d.created_at desc`,
		projectId
	).map((row) => toDevice(row, actor));
}

/**
 * Creates a device and its connection code. The code is a normal URL carrying both the server
 * address and the token, so scanning it with a phone's own camera opens a page that explains
 * what to do with it. The token sits in the fragment, which browsers never send to the server.
 */
export function createDevice(actor: Actor, projectId: string, name: string) {
	getProject(actor, projectId);
	const id = newId();
	const token = newToken('ed_');
	run(
		`insert into device (id, project_id, name, token_hash, created_by, created_at)
		 values (?, ?, ?, ?, ?, ?)`,
		id,
		projectId,
		name,
		hash(token),
		actor.user.id,
		Date.now()
	);
	const device = toDevice(get<DeviceRow>(`${selectDevice} and d.id = ?`, id)!, actor);
	return { device, code: `${getConfig().url}/connect#${token}` };
}

/** Stops the token working. The row stays so that notes still say which device sent them. */
export function revokeDevice(actor: Actor, id: string) {
	const device = get<DeviceRow>(`${selectDevice} and d.id = ?`, id);
	if (!device || !canSeeProject(actor, device.projectId)) error(404, 'Device not found');
	if (device.creatorId !== actor.user.id) {
		error(403, `Only ${device.createdBy} can revoke this device`);
	}
	run('update device set revoked_at = ? where id = ?', Date.now(), id);
}
