/*
 * Open-Source-KVM -- browser console
 *
 * Minimal DOM helpers. The app has no runtime dependencies on purpose: every
 * package that ships to a user's browser is a package someone has to keep
 * patched, and this console needs so little that a framework would be more
 * supply chain than substance.
 */

/**
 * Looks up an element by id and asserts its type.
 *
 * Throws rather than returning null: every id here is in index.html, so a miss
 * means the markup and the code have drifted apart, and failing loudly at
 * startup beats a silent no-op somewhere later.
 */
export function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (element === null) {
    throw new Error(`index.html is missing an element with id "${id}"`);
  }
  return element as T;
}

/** Replaces an element's children with `nodes`. */
export function replaceChildren(parent: Element, nodes: readonly Node[]): void {
  parent.replaceChildren(...nodes);
}

/** Builds an element with text content and optional attributes. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  attributes?: Readonly<Record<string, string>>,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (attributes) {
    for (const [name, value] of Object.entries(attributes)) {
      node.setAttribute(name, value);
    }
  }
  return node;
}

/**
 * Formats a byte count for display.
 *
 * Deliberately not localised: these are diagnostics read alongside log lines,
 * where a stable, compact form is more useful than a culturally correct one.
 */
export function formatBytes(count: number): string {
  if (count < 1024) return `${count} B`;
  if (count < 1024 * 1024) return `${(count / 1024).toFixed(1)} KiB`;
  return `${(count / (1024 * 1024)).toFixed(1)} MiB`;
}
