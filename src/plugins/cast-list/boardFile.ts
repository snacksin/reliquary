/**
 * Cast List plugin: save/load board files in the Chrome extension's format,
 * so boards move between Reliquary and the extension.
 *
 *   single board:  { kind: 'cast-list-board', version: 1, key: 'ao3:<n>', board }
 *   full backup:   { kind: 'cast-list-backup', version: 1, boards: { 'ao3:<n>': board, … } }
 *
 * The extension keys AO3 fics as 'ao3:<work number>'; Reliquary knows the
 * number from the work's source_url, which is how files find their fic.
 */
import { normalizeBoard, type Board } from './lines';

export function boardFileFor(board: Board, ao3Id: string | null, workId: string) {
	return {
		kind: 'cast-list-board',
		version: 1,
		key: ao3Id ? `ao3:${ao3Id}` : `reliquary:${workId}`,
		board: { ...board, view: { x: 24, y: 24, scale: 1 } }
	};
}

export type ParsedFile =
	| { kind: 'board'; board: Board; fileAo3: string | null }
	| { kind: 'backup'; board: Board | null; count: number }
	| { kind: 'invalid' };

export function parseBoardFile(
	text: string,
	ao3Id: string | null,
	fallbackTitle: string,
	url: string
): ParsedFile {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return { kind: 'invalid' };
	}
	if (!data || typeof data !== 'object') return { kind: 'invalid' };
	const d = data as Record<string, unknown>;

	if (d.kind === 'cast-list-board' && d.board && typeof d.board === 'object') {
		const m = typeof d.key === 'string' ? d.key.match(/^ao3:(\d+)$/) : null;
		return {
			kind: 'board',
			board: normalizeBoard(d.board, fallbackTitle, url),
			fileAo3: m ? m[1] : null
		};
	}
	if (d.kind === 'cast-list-backup' && d.boards && typeof d.boards === 'object') {
		const boards = d.boards as Record<string, unknown>;
		const hit = ao3Id ? boards[`ao3:${ao3Id}`] : undefined;
		return {
			kind: 'backup',
			board: hit ? normalizeBoard(hit, fallbackTitle, url) : null,
			count: Object.keys(boards).length
		};
	}
	return { kind: 'invalid' };
}

export function downloadJson(filename: string, data: unknown) {
	const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
	const a = document.createElement('a');
	a.href = URL.createObjectURL(blob);
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const fileSlug = (s: string) =>
	(s || 'board')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '')
		.slice(0, 40) || 'board';
