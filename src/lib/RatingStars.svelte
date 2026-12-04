<script lang="ts">
	import { Star } from '@lucide/svelte';

	/**
	 * Personal star rating control (you-layer), split out of the work page.
	 * Click a star to set it; click your current rating to clear it (→ 0).
	 * The parent owns the value and the save; this only reports the next one.
	 *
	 * Hover preview is for real mice only (pointerType === 'mouse'). iOS fires
	 * a compatibility mouseenter on tap, and the old focus preview kept the
	 * tapped star "hovered" — so clearing your rating still showed filled
	 * stars. A click also drops any preview so the result shows at once.
	 */
	type Props = {
		/** Current rating, 0 = unrated. */
		rating: number;
		onchange: (next: number) => void;
	};
	let { rating, onchange }: Props = $props();

	let hoverRating = $state(0);
	const display = $derived(hoverRating || rating);

	function pick(n: number) {
		hoverRating = 0;
		onchange(n === rating ? 0 : n);
	}
</script>

<div
	class="rating-control"
	role="group"
	aria-label="Your rating"
	onpointerleave={() => (hoverRating = 0)}
>
	<span class="rating-label" aria-hidden="true">Your rating</span>
	{#each [1, 2, 3, 4, 5] as n (n)}
		<button
			type="button"
			class="star-button"
			onclick={() => pick(n)}
			onpointerenter={(e) => {
				if (e.pointerType === 'mouse') hoverRating = n;
			}}
			aria-pressed={n <= rating}
			aria-label={n === rating
				? `${n} star${n === 1 ? '' : 's'} — your current rating; activate to clear`
				: `Rate ${n} star${n === 1 ? '' : 's'}`}
			title="Click a star to rate; click your current rating to clear"
		>
			<Star
				size={22}
				color={n <= display ? 'var(--reader-accent)' : 'var(--reader-muted)'}
				fill={n <= display ? 'var(--reader-accent)' : 'none'}
				aria-hidden="true"
			/>
		</button>
	{/each}
</div>

<style>
	/* A labeled row of five clickable stars under the author line. Stars are
	   borderless icon buttons (chrome reset); fill/outline + accent/muted
	   color are driven per-icon in the markup, so hover-preview + set state
	   read clearly across all three themes. */
	.rating-control {
		display: flex;
		align-items: center;
		gap: 2px;
		margin: 0.5rem 0 0.25rem;
	}
	.rating-label {
		font-size: 0.8rem;
		color: var(--reader-muted);
		margin-right: 0.4rem;
	}
	.star-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 1px;
		border: none;
		background: none;
		color: inherit;
		cursor: pointer;
		line-height: 0;
	}
</style>
