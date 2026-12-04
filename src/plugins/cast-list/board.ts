/**
 * Cast List plugin: the board's data — types, colors, relationship kinds,
 * and normalizeBoard, which turns anything into a valid board.
 * Ported from the Cast List Chrome extension (~/Code/cast-list/sidepanel.js);
 * the board format is the same, so boards move between the two by file.
 * Don't change what normalizeBoard/newBoard produce: that's the stored
 * format (store key 'board') and the extension's file format.
 */

export type LinkType = 'parent' | 'sibling' | 'partner' | 'ex' | 'friend' | 'rival' | 'other';

export interface Person {
	id: string;
	name: string;
	pronouns: string;
	nicknames: string[];
	note: string;
	color: string;
	x: number;
	y: number;
}

/** What the character editor edits (everything but id and position). */
export type PersonFields = Omit<Person, 'id' | 'x' | 'y'>;

export interface Link {
	id: string;
	type: LinkType;
	/** For 'parent', `from` is the parent and `to` the child. */
	from: string;
	to: string;
	label: string;
}

export interface View {
	x: number;
	y: number;
	scale: number;
}

export interface Board {
	v: 1;
	title: string;
	titleByUser: boolean;
	url: string;
	people: Person[];
	links: Link[];
	/** Kept for the extension's file format; Reliquary keeps the view per device. */
	view?: View;
	created?: number;
	updated?: number;
}

export const COLORS: Record<string, { name: string; bg: string; edge: string }> = {
	lavender: { name: 'Lavender', bg: '#e6deff', edge: '#977fdc' },
	pink: { name: 'Pink', bg: '#ffd9e3', edge: '#e68aa4' },
	peach: { name: 'Peach', bg: '#ffe3cc', edge: '#e3a06a' },
	yellow: { name: 'Yellow', bg: '#fff2bd', edge: '#d4b13e' },
	mint: { name: 'Mint', bg: '#d5f2e0', edge: '#69b98a' },
	sky: { name: 'Sky', bg: '#d8eaff', edge: '#6d9fd6' },
	lilac: { name: 'Lilac', bg: '#f4dcf8', edge: '#c178cf' },
	gray: { name: 'Gray', bg: '#ebe8ee', edge: '#9c96a4' }
};
export const COLOR_KEYS = Object.keys(COLORS);

export const TYPES: Record<LinkType, { name: string; desc: string }> = {
	parent: { name: 'Parent → child', desc: 'solid line with an arrow pointing to the child' },
	sibling: { name: 'Siblings', desc: 'solid line' },
	partner: { name: 'Partners', desc: 'double line' },
	ex: { name: 'Exes', desc: 'dashed double line' },
	friend: { name: 'Friends', desc: 'dotted line' },
	rival: { name: 'Rivals', desc: 'red zigzag' },
	other: { name: 'Something else', desc: 'thin dashed line, add your own label' }
};
export const TYPE_ORDER = Object.keys(TYPES) as LinkType[];
const isLinkType = (t: unknown): t is LinkType => typeof t === 'string' && t in TYPES;

export const newId = () =>
	(typeof crypto !== 'undefined' && crypto.randomUUID
		? crypto.randomUUID()
		: String(Math.random()).slice(2)
	).slice(0, 8);

export function newBoard(title: string, url: string): Board {
	return {
		v: 1,
		title: title || 'Untitled fic',
		titleByUser: false,
		url,
		people: [],
		links: [],
		created: Date.now()
	};
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0);

/**
 * Turn anything (the server's copy, or an imported file) into a valid
 * board. Imported files are untrusted: every field is checked, unknown
 * colors/line types fall back, and lines to missing people are dropped.
 */
export function normalizeBoard(raw: unknown, fallbackTitle: string, url: string): Board {
	const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const people: Person[] = [];
	const ids = new Set<string>();
	for (const item of Array.isArray(b.people) ? b.people.slice(0, 500) : []) {
		const p = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
		const id = str(p.id, 40);
		const name = str(p.name, 60).trim();
		if (!id || !name || ids.has(id)) continue;
		ids.add(id);
		people.push({
			id,
			name,
			pronouns: str(p.pronouns, 30),
			nicknames: (Array.isArray(p.nicknames) ? p.nicknames : [])
				.map((n) => str(n, 40).trim())
				.filter(Boolean)
				.slice(0, 12),
			note: str(p.note, 300),
			color: typeof p.color === 'string' && p.color in COLORS ? p.color : 'lavender',
			x: num(p.x),
			y: num(p.y)
		});
	}
	const links: Link[] = [];
	for (const item of Array.isArray(b.links) ? b.links.slice(0, 2000) : []) {
		const l = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
		const from = str(l.from, 40);
		const to = str(l.to, 40);
		if (!ids.has(from) || !ids.has(to) || from === to) continue;
		links.push({
			id: str(l.id, 40) || newId(),
			type: isLinkType(l.type) ? l.type : 'other',
			from,
			to,
			label: str(l.label, 40)
		});
	}
	return {
		v: 1,
		title: str(b.title, 120).trim() || fallbackTitle || 'Untitled fic',
		titleByUser: b.titleByUser === true,
		url: str(b.url, 500) || url,
		people,
		links,
		created: typeof b.created === 'number' ? b.created : Date.now(),
		updated: typeof b.updated === 'number' ? b.updated : undefined
	};
}

/**
 * The board for a fic from what the store returned (null = nothing saved
 * yet). A board whose name was never changed follows the fic's title.
 */
export function boardFromStored(saved: unknown, title: string, url: string): Board {
	const b = saved ? normalizeBoard(saved, title, url) : newBoard(title, url);
	if (!b.titleByUser && title) b.title = title;
	return b;
}

/** Same characters, lines and name (ignores timestamps and the view). */
export function sameBoard(a: Board, b: Board): boolean {
	const key = (x: Board) => JSON.stringify([x.title, x.titleByUser, x.people, x.links]);
	return key(a) === key(b);
}

/** AO3 work number from a works URL, or null. */
export function ao3IdFrom(url: string | null | undefined): string | null {
	const m = url?.match(/archiveofourown\.org\/(?:collections\/[^/]+\/)?works\/(\d+)/);
	return m ? m[1] : null;
}

/** "Parent of Theo (adopted)", from one character's point of view. */
export function relationText(link: Link, meId: string, nameOf: (id: string) => string): string {
	const o = nameOf(link.from === meId ? link.to : link.from);
	const isFrom = link.from === meId;
	let text: string;
	switch (link.type) {
		case 'parent':
			text = isFrom ? `Parent of ${o}` : `Child of ${o}`;
			break;
		case 'sibling':
			text = `Sibling of ${o}`;
			break;
		case 'partner':
			text = `Partner of ${o}`;
			break;
		case 'ex':
			text = `Ex of ${o}`;
			break;
		case 'friend':
			text = `Friend of ${o}`;
			break;
		case 'rival':
			text = `Rival of ${o}`;
			break;
		default:
			return link.label ? `${link.label}: ${o}` : `Linked to ${o}`;
	}
	return link.label ? `${text} (${link.label})` : text;
}
