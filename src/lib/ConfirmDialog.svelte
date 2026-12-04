<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * Shared confirm dialog — the native-<dialog> idiom that used to be copied
	 * into the work page, /trash, /setup and /tags (M2.1.6): modal, Cancel
	 * focused on open (Esc/Cancel are the safe paths), Esc handled explicitly
	 * (native cancel-on-Esc is unreliable with a focused child), and an
	 * explicit dialog.close() rather than relying on the browser.
	 *
	 * The parent owns `open` (bindable), `busy` and `error`. Confirm calls
	 * `onconfirm`; the parent sets `open = false` when its action is done (or
	 * leaves it open to show `error`). `onclose` fires whenever the dialog
	 * closes, however it closed.
	 */
	type Props = {
		open: boolean;
		title: string;
		/** Body copy — plain <p>s, styled here. */
		children: Snippet;
		confirmLabel: string;
		/** Shown on the confirm button while `busy`. Defaults to confirmLabel. */
		busyLabel?: string;
		cancelLabel?: string;
		/** Destructive action: danger-filled confirm button. */
		danger?: boolean;
		busy?: boolean;
		error?: string | null;
		onconfirm: () => void;
		onclose?: () => void;
	};
	let {
		open = $bindable(false),
		title,
		children,
		confirmLabel,
		busyLabel,
		cancelLabel = 'Cancel',
		danger = false,
		busy = false,
		error = null,
		onconfirm,
		onclose
	}: Props = $props();

	const uid = $props.id();
	let dialogEl = $state<HTMLDialogElement | null>(null);
	let cancelEl = $state<HTMLButtonElement | null>(null);

	// `open` drives the element. Focus Cancel once the modal has rendered.
	$effect(() => {
		const d = dialogEl;
		if (!d) return;
		if (open && !d.open) {
			d.showModal();
			queueMicrotask(() => cancelEl?.focus());
		} else if (!open && d.open) {
			d.close();
		}
	});

	function cancel() {
		open = false;
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			cancel();
		}
	}

	function handleClose() {
		open = false;
		onclose?.();
	}
</script>

<dialog
	bind:this={dialogEl}
	class="confirm-dialog"
	aria-labelledby="{uid}-title"
	{onkeydown}
	onclose={handleClose}
>
	<h2 id="{uid}-title">{title}</h2>
	<div class="body">
		{@render children()}
	</div>
	{#if error}
		<p class="dialog-error" role="alert">{error}</p>
	{/if}
	<div class="dialog-actions">
		<button type="button" class="secondary" bind:this={cancelEl} onclick={cancel}>
			{cancelLabel}
		</button>
		<button
			type="button"
			class={danger ? 'danger' : 'primary'}
			onclick={() => onconfirm()}
			disabled={busy}
		>
			{busy ? (busyLabel ?? confirmLabel) : confirmLabel}
		</button>
	</div>
</dialog>

<style>
	.confirm-dialog {
		max-width: 420px;
		width: 90vw;
		box-sizing: border-box;
		border: 1px solid var(--reader-border);
		border-radius: 6px;
		background: var(--reader-bg);
		color: var(--reader-fg);
		padding: 1.25rem 1.5rem;
		font-family: system-ui, sans-serif;
	}
	.confirm-dialog::backdrop {
		background: rgba(0, 0, 0, 0.4);
	}
	h2 {
		font-size: 1.05rem;
		margin: 0 0 0.75rem;
		font-weight: 600;
	}
	.body :global(p),
	.dialog-error {
		font-size: 0.9rem;
		line-height: 1.5;
		margin: 0 0 1rem;
	}
	.dialog-error {
		color: var(--reader-danger);
	}
	.dialog-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
	.dialog-actions button {
		font: inherit;
		font-size: 0.9rem;
		padding: 6px 14px;
		border-radius: 4px;
		cursor: pointer;
	}
	.dialog-actions button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.secondary {
		background: transparent;
		color: var(--reader-fg);
		border: 1px solid var(--reader-border);
	}
	.secondary:hover {
		background: var(--reader-card-bg);
	}
	.primary {
		background: var(--reader-fg);
		color: var(--reader-bg);
		border: 1px solid var(--reader-fg);
	}
	.primary:hover:not(:disabled) {
		background: var(--reader-accent);
	}
	.danger {
		background: var(--reader-danger);
		color: var(--reader-on-danger);
		border: 1px solid var(--reader-danger);
	}
	.danger:hover:not(:disabled) {
		opacity: 0.9;
	}
</style>
