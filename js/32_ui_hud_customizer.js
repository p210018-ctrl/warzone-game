/**
 * ============================================================================
 * 32_ui_hud_customizer.js
 * 戰術 HUD 版面、準星樣式、雷達與自定義 UI 拖曳配置管理器
 * ============================================================================
 */
(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('32_ui_hud_customizer.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const HUD_STORAGE_KEY = 'TacticalWarfare.hudCustomizer.v1';
    const CUSTOM_UI_STYLE_ID = 'tw-hud-customizer-drag-styles';

    const DEFAULT_HUD_CONFIG = Object.freeze({
        crosshair: Object.freeze({
            enabled: true,
            color: '#38ef7d',
            size: 10,
            thickness: 2,
            gap: 6,
            opacity: 0.92,
            dynamicSpread: true
        }),
        radar: Object.freeze({
            enabled: true,
            scale: 1.0,
            range: 42,
            opacity: 0.85,
            rotateWithPlayer: true
        }),
        panels: Object.freeze({
            healthArmorVisible: true,
            ammoWeaponVisible: true,
            waveScoreVisible: true,
            tacticalHintsVisible: true,
            hudScale: 1.0,
            hudOpacity: 0.92
        }),
        customElements: Object.freeze({})
    });

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) {
            return minVal;
        }
        if (val < minVal) {
            return minVal;
        }
        if (val > maxVal) {
            return maxVal;
        }
        return val;
    }

    function cloneElementMap(srcMap) {
        const out = {};
        if (!srcMap || typeof srcMap !== 'object') {
            return out;
        }
        const keys = Object.keys(srcMap);
        for (let i = 0; i < keys.length; i = i + 1) {
            const k = keys[i];
            const item = srcMap[k];
            if (!item || typeof item !== 'object') continue;
            out[k] = {
                left: typeof item.left === 'number' && Number.isFinite(item.left) ? item.left : null,
                top: typeof item.top === 'number' && Number.isFinite(item.top) ? item.top : null,
                scale: clamp(Number(item.scale) || 1.0, 0.5, 2.0),
                hidden: Boolean(item.hidden)
            };
        }
        return out;
    }

    function cloneConfig(src) {
        const s = src || DEFAULT_HUD_CONFIG;
        const ch = s.crosshair || DEFAULT_HUD_CONFIG.crosshair;
        const rd = s.radar || DEFAULT_HUD_CONFIG.radar;
        const pn = s.panels || DEFAULT_HUD_CONFIG.panels;

        return {
            crosshair: {
                enabled: Boolean(ch.enabled),
                color: String(ch.color || '#38ef7d'),
                size: clamp(Number(ch.size) || 10, 4, 28),
                thickness: clamp(Number(ch.thickness) || 2, 1, 6),
                gap: clamp(Number(ch.gap) || 6, 0, 24),
                opacity: clamp(Number(ch.opacity) ?? 0.92, 0.1, 1.0),
                dynamicSpread: Boolean(ch.dynamicSpread)
            },
            radar: {
                enabled: Boolean(rd.enabled),
                scale: clamp(Number(rd.scale) || 1.0, 0.6, 1.6),
                range: clamp(Number(rd.range) || 42, 18, 90),
                opacity: clamp(Number(rd.opacity) ?? 0.85, 0.15, 1.0),
                rotateWithPlayer: Boolean(rd.rotateWithPlayer)
            },
            panels: {
                healthArmorVisible: Boolean(pn.healthArmorVisible),
                ammoWeaponVisible: Boolean(pn.ammoWeaponVisible),
                waveScoreVisible: Boolean(pn.waveScoreVisible),
                tacticalHintsVisible: Boolean(pn.tacticalHintsVisible),
                hudScale: clamp(Number(pn.hudScale) || 1.0, 0.7, 1.4),
                hudOpacity: clamp(Number(pn.hudOpacity) ?? 0.92, 0.2, 1.0)
            },
            customElements: cloneElementMap(s.customElements)
        };
    }

    function injectCustomizerStyles() {
        const doc = global.document;
        if (!doc || doc.getElementById(CUSTOM_UI_STYLE_ID)) {
            return;
        }
        const style = doc.createElement('style');
        style.id = CUSTOM_UI_STYLE_ID;
        style.textContent = [
            '.tw-hud-edit-mode [data-custom-ui] {',
            '    outline: 1.5px dashed rgba(56, 189, 248, 0.92);',
            '    outline-offset: 2px;',
            '    cursor: grab;',
            '    touch-action: none;',
            '    pointer-events: auto !important;',
            '}',
            '.tw-hud-edit-mode [data-custom-ui]:hover {',
            '    outline-color: rgba(250, 204, 21, 0.95);',
            '}',
            '.tw-hud-edit-mode [data-custom-ui]:active {',
            '    cursor: grabbing;',
            '}'
        ].join('\n');
        doc.head.appendChild(style);
    }

    class UiHudCustomizer {
        constructor() {
            this.initialized = false;
            this.editMode = false;
            this.config = cloneConfig(DEFAULT_HUD_CONFIG);
            this._unsubscribers = [];
            this._draggingEl = null;
            this._dragKey = null;
            this._dragOffset = { x: 0, y: 0 };
            this._boundHandlers = {};
        }

        init(options) {
            const opts = options || {};
            this.config = cloneConfig(DEFAULT_HUD_CONFIG);

            if (opts.loadSaved !== false) {
                this.loadFromStorage();
            }

            if (opts.patch) {
                this.applyPatch(opts.patch, false);
            }

            injectCustomizerStyles();
            this._bindDragEvents();
            this.applyElementLayouts();
            this._syncToStateAndBus(false);

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        _bindEvents() {
            if (!EventBus || !Events) {
                return;
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this._syncToStateAndBus(false);
                    })
                );
            }
        }

        _bindDragEvents() {
            const doc = global.document;
            if (!doc || this._boundHandlers.pointerDown) {
                return;
            }

            this._boundHandlers.pointerDown = (e) => {
                if (!this.editMode) return;
                const target = e.target && e.target.closest ? e.target.closest('[data-custom-ui]') : null;
                if (!target) return;
                const key = target.getAttribute('data-custom-ui');
                if (!key) return;

                const rect = target.getBoundingClientRect();
                this._draggingEl = target;
                this._dragKey = key;
                this._dragOffset.x = e.clientX - rect.left;
                this._dragOffset.y = e.clientY - rect.top;
                e.preventDefault();
                e.stopPropagation();
            };

            this._boundHandlers.pointerMove = (e) => {
                if (!this.editMode || !this._draggingEl || !this._dragKey) return;
                const maxW = global.innerWidth || 1280;
                const maxH = global.innerHeight || 720;
                const rect = this._draggingEl.getBoundingClientRect();
                const elW = rect.width || 48;
                const elH = rect.height || 36;
                const left = clamp(e.clientX - this._dragOffset.x, 0, Math.max(0, maxW - elW));
                const top = clamp(e.clientY - this._dragOffset.y, 0, Math.max(0, maxH - elH));

                const prev = this.config.customElements[this._dragKey] || {
                    scale: 1.0,
                    hidden: false
                };
                this.config.customElements[this._dragKey] = {
                    left: Math.round(left),
                    top: Math.round(top),
                    scale: prev.scale,
                    hidden: prev.hidden
                };
                this._applySingleElementLayout(this._draggingEl, this.config.customElements[this._dragKey]);
            };

            this._boundHandlers.pointerUp = () => {
                if (this._draggingEl) {
                    this._draggingEl = null;
                    this._dragKey = null;
                    this.saveToStorage();
                    this._syncToStateAndBus(true);
                }
            };

            doc.addEventListener('pointerdown', this._boundHandlers.pointerDown, true);
            doc.addEventListener('pointermove', this._boundHandlers.pointerMove, true);
            doc.addEventListener('pointerup', this._boundHandlers.pointerUp, true);
        }

        setEditMode(active) {
            this.editMode = Boolean(active);
            const doc = global.document;
            if (doc && doc.body) {
                doc.body.classList.toggle('tw-hud-edit-mode', this.editMode);
            }
            if (!this.editMode) {
                this._draggingEl = null;
                this._dragKey = null;
            }
            this._syncToStateAndBus(true);
            return this.editMode;
        }

        isEditMode() {
            return Boolean(this.editMode);
        }

        toggleEditMode() {
            return this.setEditMode(!this.editMode);
        }

        setElementLayout(key, patch, persist) {
            if (!key || typeof key !== 'string') return;
            const cur = this.config.customElements[key] || {
                left: null,
                top: null,
                scale: 1.0,
                hidden: false
            };
            const p = patch || {};
            this.config.customElements[key] = {
                left: typeof p.left === 'number' && Number.isFinite(p.left) ? p.left : cur.left,
                top: typeof p.top === 'number' && Number.isFinite(p.top) ? p.top : cur.top,
                scale: typeof p.scale === 'number' ? clamp(p.scale, 0.5, 2.0) : cur.scale,
                hidden: typeof p.hidden === 'boolean' ? Boolean(p.hidden) : cur.hidden
            };
            if (persist !== false) {
                this.saveToStorage();
            }
            this.applyElementLayouts();
            this._syncToStateAndBus(true);
        }

        _applySingleElementLayout(el, cfg) {
            if (!el || !cfg) return;
            if (typeof cfg.left === 'number' && typeof cfg.top === 'number') {
                el.style.left = cfg.left + 'px';
                el.style.top = cfg.top + 'px';
                el.style.right = 'auto';
                el.style.bottom = 'auto';
            }
            el.style.display = cfg.hidden ? 'none' : '';
            const sc = typeof cfg.scale === 'number' ? cfg.scale : 1.0;
            el.style.transformOrigin = 'top left';
            el.style.transform = sc !== 1.0 ? 'scale(' + sc + ')' : '';
        }

        applyElementLayouts() {
            const doc = global.document;
            if (!doc) return;
            const els = doc.querySelectorAll('[data-custom-ui]');
            for (let i = 0; i < els.length; i = i + 1) {
                const el = els[i];
                const key = el.getAttribute('data-custom-ui');
                if (key && this.config.customElements[key]) {
                    this._applySingleElementLayout(el, this.config.customElements[key]);
                }
            }
        }

        triggerAction(actionName) {
            const ctrl = TacticalWarfare.MultiTouchController || TacticalWarfare.InputController || null;
            if (!ctrl) return false;
            if (!ctrl.pressedQueue) ctrl.pressedQueue = {};
            if (!ctrl.actions) ctrl.actions = {};

            if (actionName === 'jump') {
                ctrl.pressedQueue.jump = true;
            } else if (actionName === 'crouchToggle' || actionName === 'crouch') {
                ctrl.pressedQueue.crouchToggle = true;
            } else if (actionName === 'proneToggle' || actionName === 'prone') {
                ctrl.pressedQueue.proneToggle = true;
                if (typeof ctrl.setProneToggled === 'function') {
                    ctrl.setProneToggled(!ctrl.actions.prone);
                } else {
                    ctrl.actions.prone = !ctrl.actions.prone;
                }
            } else if (actionName === 'dive') {
                ctrl.pressedQueue.dive = true;
            } else {
                return false;
            }

            if (EventBus) {
                EventBus.emit(Events.INPUT_ACTION || 'input:action', {
                    action: actionName,
                    value: true,
                    source: 'hud_customizer'
                });
            }
            return true;
        }

        getConfig() {
            return cloneConfig(this.config);
        }

        applyPatch(partial, persist) {
            if (!partial || typeof partial !== 'object') {
                return this.getConfig();
            }

            if (partial.crosshair && typeof partial.crosshair === 'object') {
                Object.assign(this.config.crosshair, partial.crosshair);
            }
            if (partial.radar && typeof partial.radar === 'object') {
                Object.assign(this.config.radar, partial.radar);
            }
            if (partial.panels && typeof partial.panels === 'object') {
                Object.assign(this.config.panels, partial.panels);
            }
            if (partial.customElements && typeof partial.customElements === 'object') {
                const keys = Object.keys(partial.customElements);
                for (let i = 0; i < keys.length; i = i + 1) {
                    const k = keys[i];
                    this.config.customElements[k] = Object.assign(
                        {},
                        this.config.customElements[k] || { scale: 1.0, hidden: false },
                        partial.customElements[k] || {}
                    );
                }
            }

            this.config = cloneConfig(this.config);

            if (persist !== false) {
                this.saveToStorage();
            }

            this.applyElementLayouts();
            this._syncToStateAndBus(true);
            return this.getConfig();
        }

        resetToDefault(persist) {
            this.config = cloneConfig(DEFAULT_HUD_CONFIG);
            if (persist !== false) {
                this.saveToStorage();
            }
            const doc = global.document;
            if (doc) {
                const els = doc.querySelectorAll('[data-custom-ui]');
                for (let i = 0; i < els.length; i = i + 1) {
                    const el = els[i];
                    el.style.left = '';
                    el.style.top = '';
                    el.style.right = '';
                    el.style.bottom = '';
                    el.style.transform = '';
                    el.style.transformOrigin = '';
                    el.style.display = '';
                }
            }
            this._syncToStateAndBus(true);
            return this.getConfig();
        }

        saveToStorage() {
            try {
                if (global.localStorage) {
                    global.localStorage.setItem(HUD_STORAGE_KEY, JSON.stringify(this.config));
                    return true;
                }
            } catch (_err) {
                // 忽略儲存空間受限或隱私模式例外
            }
            return false;
        }

        loadFromStorage() {
            try {
                if (!global.localStorage) {
                    return false;
                }
                const raw = global.localStorage.getItem(HUD_STORAGE_KEY);
                if (!raw) {
                    return false;
                }
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') {
                    this.config = cloneConfig({
                        crosshair: Object.assign({}, DEFAULT_HUD_CONFIG.crosshair, parsed.crosshair || {}),
                        radar: Object.assign({}, DEFAULT_HUD_CONFIG.radar, parsed.radar || {}),
                        panels: Object.assign({}, DEFAULT_HUD_CONFIG.panels, parsed.panels || {}),
                        customElements: Object.assign({}, DEFAULT_HUD_CONFIG.customElements, parsed.customElements || {})
                    });
                    return true;
                }
            } catch (_err) {
                // 忽略 JSON 解析例外，保留預設值
            }
            return false;
        }

        _syncToStateAndBus(emitEvent) {
            const snapshot = this.getConfig();

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('hudCustom', snapshot, true);
                GameState.patch('hudEditMode', this.editMode, true);
            }

            if (emitEvent && EventBus) {
                const evtName = Events.HUD_CONFIG_CHANGED || 'hud:config_changed';
                EventBus.emit(evtName, snapshot);
            }
        }

        dispose() {
            this.setEditMode(false);
            const doc = global.document;
            if (doc && this._boundHandlers.pointerDown) {
                doc.removeEventListener('pointerdown', this._boundHandlers.pointerDown, true);
                doc.removeEventListener('pointermove', this._boundHandlers.pointerMove, true);
                doc.removeEventListener('pointerup', this._boundHandlers.pointerUp, true);
            }
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.initialized = false;
        }
    }

    const uiHudCustomizerInstance = new UiHudCustomizer();

    const moduleExport = {
        UiHudCustomizerClass: UiHudCustomizer,
        instance: uiHudCustomizerInstance,
        DEFAULT_HUD_CONFIG: DEFAULT_HUD_CONFIG,
        HUD_STORAGE_KEY: HUD_STORAGE_KEY
    };

    TacticalWarfare.UiHudCustomizer = uiHudCustomizerInstance;
    TacticalWarfare.registerModule('32_ui_hud_customizer', moduleExport);
})(window);
