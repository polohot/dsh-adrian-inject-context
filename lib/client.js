// adrian-inject-context client plugin — Settings section "Inject Context".
//
// Format: the installed-client `window.__ModuleLoader__.load` bundle (same
// shape as dsh-cost-meter's and @deepseek-ai/dsh-client-connection's client
// modules). The factory's `require` provides the browser's shared React and
// the official UI primitives package.
//
// Registers one Settings nav section via the standard settings.section slot at
// order 50, plus its own nav icon through settings.section.icon. Data flows
// exclusively through the EXISTING host routes GET /adrian-inject-context/data
// and POST /adrian-inject-context/save (store schema v2:
// { version, mode, simple, advanced } — the ACTIVE mode's dataset exclusively
// feeds the Remember: row).
//
// Layout (v0.4.1):
//  - "Injection" card: the ACTIVE dataset control (saved at once, mode only —
//    unsaved entry edits are never written as a side effect), the size of the
//    block per turn, and a preview of the exact Remember: block.
//  - "Entries" card: tabs that only choose which dataset you EDIT. Each entry
//    is a compact row (switch, title = first line, frequency, size, reorder,
//    expand, delete); an expanded row edits frequency and text.
//  - Save bar: unsaved-changes state, Discard, Save, Ctrl/Cmd+S.
// Controls come from @deepseek-ai/dsh-client-ui-primitives (Button, Switch,
// SegmentedControl, SegmentedTabs) so the section matches the shell; native
// fallbacks keep it working where a primitive is missing. Styling uses
// --dsw-* tokens only; no hardcoded colors.
window.__ModuleLoader__.load({
	id: "dsh-adrian-inject-context",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const React = require("react");
		const h = React.createElement;
		const NS = "adrian-inject-context";
		const DATA_URL = "/" + NS + "/data";
		const SAVE_URL = "/" + NS + "/save";
		const HEADER = "Remember:";
		const TEXTAREA_MAX_PX = 480;

		// DSH 0.3 recommends the "/client" specifier; 0.2 only knows the root.
		let P = {};
		for (const specifier of ["@deepseek-ai/dsh-client-ui-primitives/client", "@deepseek-ai/dsh-client-ui-primitives"]) {
			try {
				const primitives = require(specifier);
				if (primitives !== null && typeof primitives === "object") { P = primitives; break; }
			} catch (error) {
				P = {};
			}
		}

		const CSS = `
.aic-root { display: flex; flex-direction: column; gap: 24px; max-width: 760px; color: var(--dsw-alias-label-primary); padding-bottom: 8px; }
.aic-title { margin: 0; font-size: 18px; line-height: 28px; font-weight: 500; }
.aic-lead { margin: 4px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.aic-group { display: flex; flex-direction: column; gap: 10px; }
.aic-group-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 34px; }
.aic-group-title { margin: 0; font-size: 13px; line-height: 22px; font-weight: 500; }
.aic-card { background: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-1)); border: 1px solid var(--dsw-alias-border-l2); border-radius: 20px; padding: 0 16px; }
.aic-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 0; }
.aic-row + .aic-row, .aic-entry + .aic-entry { border-top: 1px solid var(--dsw-alias-border-l1); }
.aic-row-text { display: flex; flex-direction: column; min-width: 0; }
.aic-label { font-size: 14px; line-height: 22px; }
.aic-desc { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.aic-num { font-variant-numeric: tabular-nums; }
.aic-nowrap { flex: none; white-space: nowrap; }
.aic-preview { margin: 0 0 14px; max-height: 320px; overflow: auto; white-space: pre-wrap; word-break: break-word; font-family: var(--ds-font-family-code, ui-monospace, monospace); font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; padding: 10px 12px; }
.aic-entry { padding: 10px 0; }
.aic-entry-head { display: flex; align-items: center; gap: 12px; min-height: 40px; }
.aic-entry-main { flex: 1; min-width: 0; display: flex; flex-direction: column; cursor: pointer; border-radius: 8px; padding: 2px 4px; margin: -2px -4px; }
.aic-entry-main:hover .aic-entry-title { text-decoration: underline; text-decoration-color: var(--dsw-alias-border-l4); text-underline-offset: 3px; }
.aic-entry-main:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px; }
.aic-entry-title { font-size: 14px; line-height: 22px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aic-entry.off .aic-entry-title, .aic-entry.off .aic-desc { color: var(--dsw-alias-label-tertiary); }
.aic-entry-title.empty { color: var(--dsw-alias-label-tertiary); font-style: italic; }
.aic-tools { display: flex; align-items: center; gap: 2px; flex: none; }
.aic-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: none; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; padding: 0; }
.aic-icon-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.aic-icon-btn:disabled { opacity: .35; cursor: default; }
.aic-icon-btn.danger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-danger); color: var(--dsw-alias-state-error-primary); }
.aic-icon-btn svg { display: block; }
.aic-chevron { transition: transform .15s ease; }
.aic-chevron.open { transform: rotate(90deg); }
.aic-editor { display: flex; flex-direction: column; gap: 10px; padding: 8px 0 6px; }
.aic-editor-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.aic-textarea { width: 100%; box-sizing: border-box; min-height: 64px; resize: vertical; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); border: 1px solid var(--dsw-alias-border-l3); border-radius: 12px; padding: 10px 12px; font: inherit; font-size: 13px; line-height: 20px; }
.aic-textarea:focus { outline: none; border-color: var(--dsw-alias-border-selected); }
.aic-empty { padding: 18px 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-tertiary); text-align: center; }
.aic-add { display: flex; padding: 12px 0 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
.aic-card > .aic-add:first-child { border-top: none; }
.aic-bar { position: sticky; bottom: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); }
.aic-bar-state { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-tertiary); }
.aic-bar-state.dirty { color: var(--dsw-alias-label-primary); }
.aic-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--dsw-alias-label-tertiary); }
.aic-bar-state.dirty .aic-dot { background: var(--dsw-alias-state-warning-primary, #f5a524); }
.aic-bar-actions { display: flex; align-items: center; gap: 8px; flex: none; }
.aic-status { display: flex; align-items: center; gap: 8px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-success-primary); }
.aic-status.err { color: var(--dsw-alias-state-error-primary); }
.aic-link { border: none; background: transparent; padding: 0; font: inherit; color: var(--dsw-alias-label-primary); text-decoration: underline; cursor: pointer; }
.aic-error { color: var(--dsw-alias-state-error-primary); font-size: 13px; line-height: 20px; }
.aic-seg { display: inline-flex; padding: 2px; gap: 2px; border-radius: 10px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); }
.aic-seg button { border: none; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 13px; line-height: 20px; padding: 3px 12px; border-radius: 8px; cursor: pointer; }
.aic-seg button[aria-pressed="true"], .aic-seg button[aria-selected="true"] { background: var(--dsw-alias-appearance-selected-fill, var(--dsw-alias-interactive-bg-active)); color: var(--dsw-alias-label-primary); }
.aic-btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l3); background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; cursor: pointer; }
.aic-btn.primary { border-color: transparent; background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.aic-btn:disabled { opacity: .4; cursor: default; }
.aic-badge { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; margin-left: 6px; border-radius: 9px; font-size: 11px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-primary-foreground); background: var(--dsw-alias-button-primary-fill); vertical-align: 1px; }
`;

		let styleEl = null;
		function ensureStyles() {
			if (styleEl !== null || typeof document === "undefined") return;
			styleEl = document.createElement("style");
			styleEl.textContent = CSS;
			document.head.appendChild(styleEl);
		}
		function dropStyles() {
			if (styleEl !== null) {
				styleEl.remove();
				styleEl = null;
			}
		}

		// ---- small icons (currentColor, 16px grid) ----
		function svg(size, children) {
			return h("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" }, children);
		}
		function NavIcon(props) {
			const size = props !== null && typeof props === "object" && typeof props.size === "number" ? props.size : 16;
			return svg(size, [
				h("rect", { key: "a", x: 2.5, y: 2.5, width: 11, height: 11, rx: 2.5 }),
				h("path", { key: "b", d: "M5.5 6h5M5.5 8.5h5M5.5 11H8" })
			]);
		}
		const ICONS = {
			up: function () { return svg(16, h("path", { d: "M4.5 9.5 8 6l3.5 3.5" })); },
			down: function () { return svg(16, h("path", { d: "M4.5 6.5 8 10l3.5-3.5" })); },
			chevron: function (open) { return h("span", { className: "aic-chevron" + (open ? " open" : "") }, svg(16, h("path", { d: "M6.5 4.5 10 8l-3.5 3.5" }))); },
			trash: function () { return svg(16, h("path", { d: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.2c.04.6.5 1.05 1.1 1.05h3.6c.6 0 1.06-.45 1.1-1.05l.6-8.2" })); },
			plus: function () { return svg(16, h("path", { d: "M8 3.5v9M3.5 8h9" })); }
		};

		// ---- controls: shell primitives with native fallbacks ----
		function Btn(props) {
			const variant = props.variant || "outline";
			const rest = Object.assign({}, props);
			delete rest.variant;
			if (typeof P.Button === "function" || (P.Button !== null && typeof P.Button === "object")) {
				return h(P.Button, Object.assign({ type: "button", variant: variant, size: "sm" }, rest));
			}
			delete rest.icon;
			delete rest.children;
			return h("button", Object.assign({ type: "button", className: "aic-btn" + (variant === "primary" ? " primary" : "") }, rest), props.icon || null, props.children);
		}
		function Toggle(props) {
			if (typeof P.Switch === "function") return h(P.Switch, props);
			return h("input", { type: "checkbox", role: "switch", checked: props.checked, "aria-label": props.label, title: props.title, onChange: function (event) { props.onChange(event.target.checked); } });
		}
		function Segments(props) {
			if (typeof P.SegmentedControl === "function") return h(P.SegmentedControl, props);
			return h("div", { className: "aic-seg", role: "group", "aria-label": props.label },
				props.options.map(function (option) {
					return h("button", { key: option.value, type: "button", "aria-pressed": option.value === props.value ? "true" : "false", onClick: function () { if (option.value !== props.value) props.onChange(option.value); } }, option.label);
				}));
		}
		function Tabs(props) {
			if (typeof P.SegmentedTabs === "function") return h(P.SegmentedTabs, props);
			return h("div", { className: "aic-seg", role: "tablist", "aria-label": props.label },
				props.items.map(function (item) {
					return h("button", { key: item.value, id: item.id, type: "button", role: "tab", "aria-controls": item.panelId, "aria-selected": item.value === props.value ? "true" : "false", onClick: function () { if (item.value !== props.value) props.onChange(item.value); } }, item.label);
				}));
		}

		// ---- pure helpers ----
		const DATASETS = ["simple", "advanced"];
		const DATASET_LABEL = { simple: "Simple", advanced: "Advanced" };
		let keySeq = 0;
		function nextKey() { keySeq += 1; return "k" + keySeq; }

		function withKeys(lessons, previous) {
			return lessons.map(function (entry, index) {
				const prior = previous !== undefined ? previous[index] : undefined;
				return Object.assign({}, entry, { _k: prior !== undefined && typeof prior._k === "string" ? prior._k : nextKey() });
			});
		}
		function stripKeys(lessons) {
			return lessons.map(function (entry) {
				const out = { text: typeof entry.text === "string" ? entry.text : "", enabled: entry.enabled === true, everyTurn: entry.everyTurn !== false };
				if (typeof entry.id === "number") out.id = entry.id;
				return out;
			});
		}
		function lessonsIn(store, name) {
			const dataset = store !== null && store[name] !== null && typeof store[name] === "object" ? store[name] : null;
			return dataset !== null && Array.isArray(dataset.lessons) ? dataset.lessons : [];
		}
		function datasetsSnapshot(store) {
			return JSON.stringify({ simple: stripKeys(lessonsIn(store, "simple")), advanced: stripKeys(lessonsIn(store, "advanced")) });
		}
		function entryTitle(text) {
			const lines = (typeof text === "string" ? text : "").split(/\r?\n/);
			for (const line of lines) {
				const trimmed = line.trim();
				if (trimmed !== "") return trimmed;
			}
			return "";
		}
		function isLive(entry) {
			return entry.enabled === true && typeof entry.text === "string" && entry.text.trim() !== "";
		}
		// Mirrors the host's composeBlock: one "- text" line per live entry.
		function blockFor(entries) {
			if (entries.length === 0) return "";
			return HEADER + "\n" + entries.map(function (entry) { return "- " + entry.text; }).join("\n");
		}
		function formatCount(n) { return n.toLocaleString("en-US"); }
		function roughTokens(chars) {
			const tokens = Math.ceil(chars / 4);
			return tokens >= 1000 ? (tokens / 1000).toFixed(1) + "k" : String(tokens);
		}
		function autoSize(el) {
			if (el === null) return;
			el.style.height = "auto";
			el.style.height = Math.min(el.scrollHeight + 2, TEXTAREA_MAX_PX) + "px";
		}
		function errorText(error) { return error && error.message ? error.message : String(error); }

		function postStore(body) {
			return fetch(SAVE_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
				.then(function (res) {
					return res.json().then(function (value) { return { ok: res.ok, value: value }; });
				})
				.then(function (outcome) {
					if (!outcome.ok) throw new Error(outcome.value && outcome.value.error ? outcome.value.error : "save failed");
					return outcome.value;
				});
		}

		function InjectContextSection() {
			const [store, setStore] = React.useState(null);
			const [baseline, setBaseline] = React.useState("");
			const [tab, setTab] = React.useState("simple");
			const [loadError, setLoadError] = React.useState(null);
			const [status, setStatus] = React.useState(null);
			const [saving, setSaving] = React.useState(false);
			const [modeBusy, setModeBusy] = React.useState(false);
			const [open, setOpen] = React.useState({});
			const [showPreview, setShowPreview] = React.useState(false);
			const statusTimer = React.useRef(null);
			const focusKey = React.useRef(null);

			function adopt(saved, previous) {
				const next = Object.assign({}, saved);
				for (const name of DATASETS) next[name] = { lessons: withKeys(lessonsIn(saved, name), previous !== undefined ? lessonsIn(previous, name) : undefined) };
				return next;
			}

			React.useEffect(function () {
				ensureStyles();
				let alive = true;
				fetch(DATA_URL, { cache: "no-store" })
					.then(function (res) { return res.json(); })
					.then(function (value) {
						if (!alive) return;
						if (value !== null && typeof value === "object" && value.version === 2) {
							const adopted = adopt(value);
							setStore(adopted);
							setBaseline(datasetsSnapshot(adopted));
							setTab(value.mode === "advanced" ? "advanced" : "simple");
						} else {
							setLoadError("unexpected store payload");
						}
					})
					.catch(function (error) {
						if (alive) setLoadError(errorText(error));
					});
				return function () {
					alive = false;
					if (statusTimer.current !== null) clearTimeout(statusTimer.current);
				};
			}, []);

			const dirty = store !== null && datasetsSnapshot(store) !== baseline;

			React.useEffect(function () {
				if (!dirty) return undefined;
				const warn = function (event) { event.preventDefault(); event.returnValue = ""; };
				window.addEventListener("beforeunload", warn);
				return function () { window.removeEventListener("beforeunload", warn); };
			}, [dirty]);

			React.useEffect(function () {
				if (focusKey.current === null) return;
				const el = document.getElementById(NS + "-text-" + focusKey.current);
				focusKey.current = null;
				if (el !== null) { autoSize(el); el.focus(); }
			});

			// Success notes fade; errors stay until dismissed or replaced.
			function say(text, kind, action) {
				if (statusTimer.current !== null) { clearTimeout(statusTimer.current); statusTimer.current = null; }
				setStatus({ text: text, kind: kind, action: action || null });
				if (kind === "ok") {
					statusTimer.current = setTimeout(function () { statusTimer.current = null; setStatus(null); }, action ? 8000 : 4000);
				}
			}

			// Active dataset: saves the MODE only, so unsaved entry edits are
			// never written as a side effect; local edits stay as they are.
			function setActive(next) {
				if (store === null || modeBusy || next === store.mode) return;
				setModeBusy(true);
				postStore({ mode: next })
					.then(function (saved) {
						setStore(function (current) { return Object.assign({}, current, { mode: saved.mode }); });
						say(DATASET_LABEL[saved.mode] + " is now injected.", "ok");
					})
					.catch(function (error) { say("Could not change the active dataset: " + errorText(error), "err"); })
					.then(function () { setModeBusy(false); });
			}

			function save() {
				if (saving || store === null || !dirty) return;
				setSaving(true);
				const sent = store;
				postStore({ simple: { lessons: stripKeys(lessonsIn(sent, "simple")) }, advanced: { lessons: stripKeys(lessonsIn(sent, "advanced")) } })
					.then(function (saved) {
						const adopted = adopt(saved, sent);
						setStore(adopted);
						setBaseline(datasetsSnapshot(adopted));
						say("Saved.", "ok");
					})
					.catch(function (error) { say("Save failed: " + errorText(error), "err"); })
					.then(function () { setSaving(false); });
			}

			function discard() {
				if (store === null || !dirty) return;
				const before = JSON.parse(baseline);
				const restored = Object.assign({}, store);
				for (const name of DATASETS) restored[name] = { lessons: withKeys(before[name]) };
				setStore(restored);
				setOpen({});
				say("Changes discarded.", "ok");
			}

			// ---- edits on the dataset shown in the editor tab ----
			const lessons = lessonsIn(store, tab);
			function replaceLessons(next) {
				setStore(function (current) { return Object.assign({}, current, { [tab]: { lessons: next } }); });
			}
			function patchAt(index, patch) {
				replaceLessons(lessons.map(function (entry, at) { return at === index ? Object.assign({}, entry, patch) : entry; }));
			}
			function move(index, delta) {
				const target = index + delta;
				if (target < 0 || target >= lessons.length) return;
				const next = lessons.slice();
				const moved = next.splice(index, 1)[0];
				next.splice(target, 0, moved);
				replaceLessons(next);
			}
			function removeAt(index) {
				const entry = lessons[index];
				replaceLessons(lessons.filter(function (row, at) { return at !== index; }));
				const restore = { tab: tab, index: index, entry: entry };
				const title = entryTitle(entry.text);
				say("Deleted “" + (title === "" ? "empty entry" : title.slice(0, 40)) + "”.", "ok", {
					label: "Undo",
					run: function () {
						setStore(function (current) {
							const list = lessonsIn(current, restore.tab).slice();
							list.splice(Math.min(restore.index, list.length), 0, restore.entry);
							return Object.assign({}, current, { [restore.tab]: { lessons: list } });
						});
						setStatus(null);
					}
				});
			}
			function addEntry() {
				const key = nextKey();
				replaceLessons(lessons.concat([{ text: "", enabled: true, everyTurn: true, _k: key }]));
				setOpen(function (current) { return Object.assign({}, current, { [key]: true }); });
				focusKey.current = key;
			}
			function toggleOpen(key) {
				setOpen(function (current) { return Object.assign({}, current, { [key]: !current[key] }); });
			}

			// Ctrl/Cmd+S anywhere while this section is open: the section only
			// mounts while Settings shows it, so a document listener is scoped.
			const saveRef = React.useRef(save);
			saveRef.current = save;
			React.useEffect(function () {
				const onKeyDown = function (event) {
					if ((event.ctrlKey || event.metaKey) && !event.altKey && String(event.key).toLowerCase() === "s") {
						event.preventDefault();
						saveRef.current();
					}
				};
				document.addEventListener("keydown", onKeyDown);
				return function () { document.removeEventListener("keydown", onKeyDown); };
			}, []);

			if (loadError !== null) {
				return h("div", { className: "aic-root" },
					h("h2", { className: "aic-title" }, "Inject Context"),
					h("p", { className: "aic-error", role: "alert" }, "Could not load the entries: " + loadError));
			}
			if (store === null) {
				return h("div", { className: "aic-root" },
					h("h2", { className: "aic-title" }, "Inject Context"),
					h("p", { className: "aic-desc" }, "Loading…"));
			}

			// ---- injection summary (the ACTIVE dataset, as saved or edited) ----
			const activeName = store.mode === "advanced" ? "advanced" : "simple";
			const activeLive = lessonsIn(store, activeName).filter(isLive);
			const everyTurn = activeLive.filter(function (entry) { return entry.everyTurn !== false; });
			const firstTurnBlock = blockFor(activeLive);
			const laterBlock = blockFor(everyTurn);
			const onceCount = activeLive.length - everyTurn.length;

			const injectionCard = h("div", { className: "aic-group" },
				h("div", { className: "aic-group-head" }, h("h3", { className: "aic-group-title" }, "Injection")),
				h("div", { className: "aic-card" },
					h("div", { className: "aic-row" },
						h("div", { className: "aic-row-text" },
							h("span", { className: "aic-label" }, "Active dataset"),
							h("span", { className: "aic-desc" }, "Only this dataset is injected. The other one is kept for later.")),
						h(Segments, {
							id: NS + "-active",
							label: "Active dataset",
							value: activeName,
							disabled: modeBusy,
							options: DATASETS.map(function (name) { return { value: name, label: DATASET_LABEL[name] }; }),
							onChange: setActive
						})),
					h("div", { className: "aic-row" },
						h("div", { className: "aic-row-text" },
							h("span", { className: "aic-label" }, "Added to each message"),
							h("span", { className: "aic-desc aic-num", title: "Rough estimate: 4 characters per token" },
								activeLive.length === 0
									? "Nothing — no entry is on."
									: everyTurn.length + " every turn" + (onceCount > 0 ? " + " + onceCount + " on the first message" : "") +
										" · " + formatCount(laterBlock.length) + " characters (~" + roughTokens(laterBlock.length) + " tokens) per message" +
										(onceCount > 0 ? ", " + formatCount(firstTurnBlock.length) + " on the first" : ""))),
						h(Btn, { variant: "ghost", className: "aic-nowrap", "aria-expanded": showPreview ? "true" : "false", onClick: function () { setShowPreview(!showPreview); }, disabled: activeLive.length === 0 }, showPreview ? "Hide preview" : "Preview")),
					showPreview && activeLive.length > 0
						? h("pre", { className: "aic-preview", "aria-label": "Preview of the first message of a session" }, firstTurnBlock)
						: null));

			// ---- entries editor ----
			const rows = lessons.map(function (entry, index) {
				const key = entry._k;
				const expanded = open[key] === true;
				const title = entryTitle(entry.text);
				const chars = typeof entry.text === "string" ? entry.text.length : 0;
				const textId = NS + "-text-" + key;
				return h("div", { key: key, className: "aic-entry" + (entry.enabled === true ? "" : " off") },
					h("div", { className: "aic-entry-head" },
						h(Toggle, {
							checked: entry.enabled === true,
							label: "Turn on “" + (title === "" ? "untitled entry" : title.slice(0, 60)) + "”",
							onChange: function (next) { patchAt(index, { enabled: next }); }
						}),
						h("div", {
							className: "aic-entry-main",
							role: "button",
							tabIndex: 0,
							"aria-expanded": expanded ? "true" : "false",
							"aria-controls": textId,
							onClick: function () { toggleOpen(key); },
							onKeyDown: function (event) { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleOpen(key); } }
						},
							h("span", { className: "aic-entry-title" + (title === "" ? " empty" : "") }, title === "" ? "Empty entry" : title),
							h("span", { className: "aic-desc aic-num" },
								(entry.everyTurn !== false ? "Every turn" : "First message only") + " · " + formatCount(chars) + " characters" +
								(entry.enabled === true && title === "" ? " · not injected while empty" : ""))),
						h("div", { className: "aic-tools" },
							h("button", { type: "button", className: "aic-icon-btn", "aria-label": "Move up", title: "Move up", disabled: index === 0, onClick: function () { move(index, -1); } }, ICONS.up()),
							h("button", { type: "button", className: "aic-icon-btn", "aria-label": "Move down", title: "Move down", disabled: index === lessons.length - 1, onClick: function () { move(index, 1); } }, ICONS.down()),
							h("button", { type: "button", className: "aic-icon-btn", "aria-label": expanded ? "Close editor" : "Edit", title: expanded ? "Close editor" : "Edit", "aria-expanded": expanded ? "true" : "false", onClick: function () { toggleOpen(key); } }, ICONS.chevron(expanded)),
							h("button", { type: "button", className: "aic-icon-btn danger", "aria-label": "Delete", title: "Delete", onClick: function () { removeAt(index); } }, ICONS.trash()))),
					expanded
						? h("div", { className: "aic-editor" },
							h("div", { className: "aic-editor-bar" },
								h(Segments, {
									id: NS + "-freq-" + key,
									label: "When to inject",
									value: entry.everyTurn !== false ? "every" : "once",
									options: [{ value: "every", label: "Every turn" }, { value: "once", label: "First message only" }],
									onChange: function (next) { patchAt(index, { everyTurn: next === "every" }); }
								}),
								h("span", { className: "aic-desc aic-num" }, formatCount(chars) + " characters · ~" + roughTokens(chars + 2) + " tokens")),
							h("textarea", {
								id: textId,
								className: "aic-textarea",
								placeholder: "Text to add after your message…",
								"aria-label": "Entry text",
								value: typeof entry.text === "string" ? entry.text : "",
								ref: autoSize,
								onChange: function (event) { autoSize(event.target); patchAt(index, { text: event.target.value }); }
							}))
						: null);
			});

			const tabItems = DATASETS.map(function (name) {
				const count = lessonsIn(store, name).length;
				return {
					value: name,
					id: NS + "-tab-" + name,
					panelId: NS + "-panel",
					label: h("span", null, DATASET_LABEL[name] + " (" + count + ")", name === activeName ? h("span", { className: "aic-badge" }, "Active") : null)
				};
			});

			const entriesCard = h("div", { className: "aic-group" },
				h("div", { className: "aic-group-head" },
					h("h3", { className: "aic-group-title" }, "Entries"),
					h(Tabs, { items: tabItems, value: tab, label: "Dataset to edit", size: "sm", onChange: function (next) { setTab(next); } })),
				h("div", { className: "aic-card", id: NS + "-panel", role: "tabpanel", "aria-labelledby": NS + "-tab-" + tab },
					rows.length === 0 ? h("p", { className: "aic-empty" }, "No entries in " + DATASET_LABEL[tab] + " yet.") : rows,
					h("div", { className: "aic-add" },
						h(Btn, { variant: "ghost", icon: ICONS.plus(), onClick: addEntry }, "Add entry"))),
				tab !== activeName
					? h("p", { className: "aic-desc" }, DATASET_LABEL[tab] + " is not injected now. To use it, set it as the active dataset above.")
					: null);

			const statusEl = status !== null
				? h("span", { className: "aic-status" + (status.kind === "err" ? " err" : "") },
					status.text,
					status.action !== null ? h("button", { type: "button", className: "aic-link", onClick: status.action.run }, status.action.label) : null,
					status.kind === "err" ? h("button", { type: "button", className: "aic-link", "aria-label": "Dismiss", onClick: function () { setStatus(null); } }, "Dismiss") : null)
				: null;

			const bar = h("div", { className: "aic-bar" },
				h("div", { className: "aic-bar-state" + (dirty ? " dirty" : ""), role: "status", "aria-live": "polite" },
					statusEl !== null ? statusEl : [h("span", { key: "d", className: "aic-dot" }), h("span", { key: "t" }, dirty ? "Unsaved changes" : "All changes saved")]),
				h("div", { className: "aic-bar-actions" },
					h(Btn, { variant: "ghost", disabled: !dirty || saving, onClick: discard }, "Discard"),
					h(Btn, { variant: "primary", disabled: !dirty || saving, onClick: save, title: "Save (Ctrl+S)" }, saving ? "Saving…" : "Save")));

			return h("div", { className: "aic-root" },
				h("div", null,
					h("h2", { className: "aic-title" }, "Inject Context"),
					h("p", { className: "aic-lead" }, "Your own text, added right after each message you send. Store: ~/.dsh/adrian-inject-context.json")),
				injectionCard,
				entriesCard,
				bar);
		}

		// Stick-to-bottom companion. The shell's follow-the-tip rule fires only
		// when the last conversation node has kind "user"; this plugin's sourced
		// row has kind "context", so the shell stops auto-scrolling while the
		// plugin is active. While the reader sits at the bottom of the chat
		// scroller, keep the view pinned to the newest content after DOM
		// changes. Reader scrolls upward are never fought (the 25px rule
		// mirrors the shell's own at-bottom heuristic).
		function startScrollCompanion() {
			const SCROLL_MATCH = '[class*="scrollBody"]';
			const SEAT_MATCH = '[data-composer-seat]';
			const NEAR_BOTTOM_PX = 25;
			let scroller = null;
			let wasAtBottom = true;
			const atBottom = function () {
				return scroller !== null && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= NEAR_BOTTOM_PX;
			};
			const find = function () {
				if (scroller !== null && scroller.isConnected) return scroller;
				scroller = null;
				const candidates = document.querySelectorAll(SCROLL_MATCH);
				for (const el of candidates) {
					if (el.querySelector(SEAT_MATCH) !== null) { scroller = el; break; }
				}
				if (scroller !== null && scroller.dataset.aicPinAttached !== "1") {
					scroller.dataset.aicPinAttached = "1";
					scroller.addEventListener("scroll", function () { wasAtBottom = atBottom(); }, { passive: true });
				}
				return scroller;
			};
			const pin = function () {
				const el = find();
				if (el === null || !wasAtBottom) return;
				if (!atBottom()) el.scrollTop = el.scrollHeight;
			};
			const observer = new MutationObserver(function () { find(); pin(); });
			observer.observe(document.body, { childList: true, subtree: true });
			return function () { observer.disconnect(); };
		}

		exports.name = NS;
		// Declare the client service we touch (canonical settings.section form:
		// inject: ['slots'] + ctx.slots). Without the declaration the plugin
		// starts before the slots service exists and a ctx.get() lookup silently
		// misses — the registration race that kept the nav entry from appearing.
		exports.inject = ["slots"];

		// Client plugin body: register the Settings section through the standard
		// settings.section slot (the registry dshmarket's "Plugin Market" at
		// order 40 and dsh-cost-meter's "Cost" at order 30 use), at order 50 so
		// the entry sits directly under Plugin Market in the nav rail, and its
		// own nav icon through settings.section.icon (keyed by the section id;
		// the shell falls back to the generic gear when none is registered).
		exports.apply = function (ctx) {
			const slots = ctx.slots;
			if (slots === undefined) {
				console.warn("[adrian-inject-context] settings section skipped: slots service unavailable");
				return;
			}
			ctx.effect(function () {
				ensureStyles();
				return slots.inject("settings.section", function () {
					return slots.register(
						{
							name: "settings.section",
							id: NS,
							order: 50,
							label: "Inject Context",
							inject: function () { return {}; }
						},
						function () {
							return h(InjectContextSection, null);
						}
					);
				});
			}, NS + ": settings section");
			ctx.effect(function () {
				return slots.inject("settings.section.icon", function () {
					return slots.register({ name: "settings.section.icon", id: NS }, NavIcon);
				});
			}, NS + ": settings nav icon");
			let stopScrollCompanion = null;
			ctx.effect(function () {
				try {
					stopScrollCompanion = startScrollCompanion();
				} catch (error) {
					console.warn("[adrian-inject-context] scroll companion skipped: " + (error instanceof Error ? error.message : String(error)));
				}
			}, NS + ": scroll companion");
			return function () {
				if (stopScrollCompanion !== null) stopScrollCompanion();
				dropStyles();
			};
		};

		return module.exports;
	}
});
