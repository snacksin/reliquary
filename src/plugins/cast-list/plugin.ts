import { UsersRound } from '@lucide/svelte';
import type { ReliquaryPlugin } from '$lib/plugins/types';
import CastBoard from './CastBoard.svelte';

/**
 * Cast List: a sticky-note family tree of characters for each fic.
 * Same board as the Cast List Chrome extension (~/Code/cast-list); boards
 * move between the two with "Save to a file" / "Load from a file".
 */
const plugin: ReliquaryPlugin = {
	id: 'cast-list',
	name: 'Cast List',
	description:
		'A family tree of characters for each fic: drag-around cards with pronouns and nicknames, and a different line for each kind of relationship.',
	icon: UsersRound,
	defaultEnabled: true,
	readerPanel: CastBoard,
	// Phones: a strip of names + pronouns along the bottom while reading.
	readerStrip: true
};

export default plugin;
