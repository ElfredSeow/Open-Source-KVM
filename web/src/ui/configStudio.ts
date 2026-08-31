/*
 * Open-Source-KVM -- browser console
 *
 * The configuration studio: edit barrier.conf in the browser, with the same
 * grammar the C++ server enforces, and no server involved at all.
 *
 * This is the part of the Qt GUI that a browser can replace outright. Editing a
 * text file, validating it, and showing what it describes needs no privileged
 * access to anything, so there has never been a good reason to require a
 * desktop install for it.
 */

import { ConfigParseError, type ConfigModel, type LinkModel } from '../config/model.js';
import { parse } from '../config/parse.js';
import { serialize } from '../config/serialize.js';
import { byId, el } from './dom.js';

const STORAGE_KEY = 'open-source-kvm.config-draft';

const STARTER_CONFIG = `# Edit this, or load a barrier.conf from disk.
#
# Screens are the machines sharing the keyboard and mouse. Links say which
# screen is on which side of which -- and they are not implied in both
# directions, so each screen states the way back as well.

section: screens
	desktop:
	laptop:
end

section: links
	desktop:
		right = laptop
	laptop:
		left = desktop
end

section: options
	# Uncomment to require a modifier before the cursor will cross an edge.
	# switchNeedsShift = true
end
`;

/** Renders one screen's links as a compact "left -> other" list. */
function describeLinks(links: readonly LinkModel[], screen: string): string[] {
  return links
    .filter((link) => link.from === screen)
    .map((link) => {
      const from = link.fromRange;
      const to = link.toRange;
      // A range of 0-100 is the whole edge and is what almost every config
      // uses, so showing it would be noise.
      const whole = (r: readonly [number, number]) => r[0] === 0 && r[1] === 100;
      const fromPart = whole(from) ? '' : `(${from[0]}-${from[1]}%)`;
      const toPart = whole(to) ? '' : `(${to[0]}-${to[1]}%)`;
      return `${link.side}${fromPart} → ${link.to}${toPart}`;
    });
}

function summarise(model: ConfigModel): HTMLElement {
  const wrapper = el('div');

  const screens = el('div', undefined, { class: 'summary' });
  for (const screen of model.screens) {
    const card = el('div');
    card.append(el('dt', screen.name));

    const links = describeLinks(model.links, screen.name);
    card.append(el('dd', links.length > 0 ? links.join('\n') : 'no links'));

    if (screen.aliases.length > 0) {
      card.append(el('dd', `also known as ${screen.aliases.join(', ')}`, { class: 'hint' }));
    }
    const optionCount = Object.keys(screen.options).length;
    if (optionCount > 0) {
      card.append(el('dd', `${optionCount} screen option(s)`, { class: 'hint' }));
    }
    screens.append(card);
  }
  wrapper.append(screens);

  const globalOptions = Object.entries(model.options);
  if (globalOptions.length > 0) {
    wrapper.append(el('h2', 'Global options'));
    const table = el('table', undefined, { class: 'options' });
    const body = el('tbody');
    for (const [name, value] of globalOptions) {
      const row = el('tr');
      row.append(el('td', name), el('td', String(value)));
      body.append(row);
    }
    table.append(body);
    wrapper.append(table);
  }

  if (model.rules.length > 0) {
    wrapper.append(el('h2', `Hotkeys and actions (${model.rules.length})`));
  }

  return wrapper;
}

export function startConfigStudio(): void {
  const editor = byId<HTMLTextAreaElement>('config-text');
  const status = byId<HTMLParagraphElement>('config-status');
  const summary = byId<HTMLDivElement>('config-summary');
  const fileInput = byId<HTMLInputElement>('config-file');
  const downloadButton = byId<HTMLButtonElement>('config-download');
  const formatButton = byId<HTMLButtonElement>('config-format');
  const copyButton = byId<HTMLButtonElement>('config-copy');

  let current: ConfigModel | null = null;

  function validate(): void {
    const text = editor.value;
    try {
      const model = parse(text);
      current = model;
      status.textContent = `Valid — ${model.screens.length} screen(s), ${model.links.length} link(s).`;
      status.dataset['state'] = 'ok';
      summary.replaceChildren(summarise(model));
      downloadButton.disabled = false;
      formatButton.disabled = false;
      copyButton.disabled = false;
    } catch (error) {
      current = null;
      // The parser reports the line, which is the only thing that makes an
      // error in a config file actionable.
      status.textContent =
        error instanceof ConfigParseError
          ? `Invalid — ${error.message}`
          : `Invalid — ${(error as Error).message}`;
      status.dataset['state'] = 'error';
      summary.replaceChildren();
      downloadButton.disabled = true;
      formatButton.disabled = true;
      copyButton.disabled = true;
    }

    try {
      localStorage.setItem(STORAGE_KEY, text);
    } catch {
      // Storage being unavailable is not worth interrupting an edit over.
    }
  }

  const stored = ((): string | null => {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      // Private window, cleared site data, or storage blocked outright.
      return null;
    }
  })();
  editor.value = stored ?? STARTER_CONFIG;

  let debounce: ReturnType<typeof setTimeout> | undefined;
  editor.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(validate, 200);
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file === undefined) return;
    void file.text().then((text) => {
      editor.value = text;
      validate();
    });
  });

  formatButton.addEventListener('click', () => {
    if (current === null) return;
    // Re-emitting from the model normalises spacing and section order. It is
    // stable: formatting an already-formatted file changes nothing.
    editor.value = serialize(current);
    validate();
  });

  copyButton.addEventListener('click', () => {
    void navigator.clipboard.writeText(editor.value).then(
      () => {
        status.textContent = 'Copied to the clipboard.';
      },
      () => {
        status.textContent = 'The browser refused clipboard access.';
      },
    );
  });

  downloadButton.addEventListener('click', () => {
    if (current === null) return;
    const blob = new Blob([serialize(current)], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = el('a');
    link.href = url;
    link.download = 'barrier.conf';
    link.click();
    URL.revokeObjectURL(url);
  });

  validate();
}
