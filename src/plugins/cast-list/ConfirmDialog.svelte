<script lang="ts">
	/*
	 * Cast List plugin: a yes/no question in a native <dialog>, the house
	 * way (as the reader's Move to Trash): Cancel is focused, Esc or Cancel
	 * closes without acting, and close() is always explicit.
	 *
	 *   const ok = await confirmDialog.ask({ title, body, confirm: 'Clear', danger: true });
	 */
	interface Question {
		title: string;
		body: string;
		confirm: string;
		danger?: boolean;
	}

	let dlg = $state<HTMLDialogElement | null>(null);
	let cancelEl = $state<HTMLButtonElement | null>(null);
	let q = $state<Question | null>(null);
	let settle: ((ok: boolean) => void) | null = null;

	export function ask(question: Question): Promise<boolean> {
		settle?.(false);
		q = question;
		return new Promise((resolve) => {
			settle = resolve;
			dlg?.showModal();
			queueMicrotask(() => cancelEl?.focus());
		});
	}

	function finish(ok: boolean) {
		const s = settle;
		settle = null;
		if (dlg?.open) dlg.close();
		s?.(ok);
	}

	function onKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			finish(false);
		}
	}
</script>

<dialog
	class="cl-dialog"
	bind:this={dlg}
	aria-labelledby="cl-confirm-title"
	onkeydown={onKeydown}
	onclose={() => finish(false)}
>
	{#if q}
		<h2 id="cl-confirm-title">{q.title}</h2>
		<p>{q.body}</p>
		<div class="cl-actions">
			<button
				type="button"
				class="cl-btn secondary"
				bind:this={cancelEl}
				onclick={() => finish(false)}>Cancel</button
			>
			<button
				type="button"
				class="cl-btn {q.danger ? 'danger' : 'primary'}"
				onclick={() => finish(true)}>{q.confirm}</button
			>
		</div>
	{/if}
</dialog>

<style>
	p {
		font-size: 0.9rem;
		line-height: 1.5;
		margin: 0 0 1rem;
	}
</style>
