(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('38_game_runtime.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const TACTICAL_THEME = Object.freeze({
        panelBg: 'rgba(18, 20, 22, 0.90)',
        panelBorder: 'rgba(130, 138, 132, 0.26)',
        subBarBg: 'rgba(14, 16, 18, 0.82)',
        textPrimary: '#e6e8e3',
        textMuted: '#9ea39b',
        deployBg: '#4f5d3a',
        deployBorder: '#768858',
        deployText: '#f4f6f0',
        btnBg: '#232629',
        btnBorder: 'rgba(155, 162, 154, 0.24)',
        btnActiveBg: '#5c5236',
        btnActiveBorder: '#c29b48',
        btnActiveText: '#f7f3e8',
        accentSand: '#c8a252',
        accentOlive: '#6f874b',
        dangerBorder: 'rgba(185, 74, 66, 0.48)',
        dangerText: '#d9736c'
    });

    class GameRuntime {
        constructor() {
            this.initialized = false;
            this.bootstrap = null;

            this._container = null;
            this._lobbyOverlay = null;
            this._gameOverOverlay = null;
            this._quickBar = null;
            this._selectedWeaponId = 'M4A1';

            this._unsubscribers = [];
            this._domListeners = [];
        }

        _getInputController() {
            return (
                TacticalWarfare.MultiTouchController ||
                TacticalWarfare.InputController ||
                TacticalWarfare.InputSystem ||
                null
            );
        }

        init(options) {
            const opts = options || {};
            const doc = global.document;
            this._container = opts.container || (doc ? doc.body : null);
            this.bootstrap = opts.bootstrap || TacticalWarfare.MainBootstrap || null;

            if (GameState && typeof GameState.get === 'function') {
                this._selectedWeaponId = GameState.get('weapon.currentId', null)
                    || GameState.get('weapons.activeId', null)
                    || 'M4A1';
            }

            if (doc && this._container && !this._lobbyOverlay) {
                this._buildOverlays(doc);
                this._bindDomEvents(doc);
            }

            if (!this.initialized) {
                this._bindBusEvents();
                this.initialized = true;
            }

            if (this.bootstrap && typeof this.bootstrap.init === 'function' && !this.bootstrap.initialized) {
                this.bootstrap.init(opts.bootstrapOptions || {});
            }

            const inputCtrl = this._getInputController();
            if (inputCtrl && typeof inputCtrl.init === 'function' && !inputCtrl.initialized) {
                inputCtrl.init(opts.input || {});
            }

            this._highlightWeaponButton(this._selectedWeaponId);

            const phase = GameState && typeof GameState.get === 'function'
                ? GameState.get('phase', 'lobby')
                : 'lobby';
            this._syncOverlayForPhase(phase);

            return this;
        }

        _buildOverlays(doc) {
            const t = TACTICAL_THEME;

            const lobby = doc.createElement('div');
            lobby.id = 'tw-lobby-overlay';
            lobby.style.cssText = [
                'position:fixed',
                'left:0',
                'right:0',
                'bottom:28px',
                'z-index:700',
                'display:flex',
                'flex-direction:column',
                'align-items:center',
                'gap:10px',
                'pointer-events:none',
                'font-family:system-ui,-apple-system,sans-serif',
                'color:' + t.textPrimary
            ].join(';');

            lobby.innerHTML = [
                '<div style="pointer-events:auto;display:flex;flex-wrap:wrap;justify-content:center;gap:8px;background:' + t.panelBg + ';border:1px solid ' + t.panelBorder + ';border-radius:4px;padding:10px 14px;backdrop-filter:blur(6px);">',
                '<button type="button" data-rt="start" style="padding:9px 20px;border-radius:3px;border:1px solid ' + t.deployBorder + ';background:' + t.deployBg + ';color:' + t.deployText + ';font-size:13px;font-weight:700;cursor:pointer;letter-spacing:0.08em;">DEPLOY / 開始作戰</button>',
                '<button type="button" data-rt="weapon" data-weapon="M4A1" style="padding:8px 12px;border-radius:3px;border:1px solid ' + t.btnBorder + ';background:' + t.btnBg + ';color:' + t.textPrimary + ';font-size:12px;font-weight:600;cursor:pointer;letter-spacing:0.04em;">M4A1</button>',
                '<button type="button" data-rt="weapon" data-weapon="MP5" style="padding:8px 12px;border-radius:3px;border:1px solid ' + t.btnBorder + ';background:' + t.btnBg + ';color:' + t.textPrimary + ';font-size:12px;font-weight:600;cursor:pointer;letter-spacing:0.04em;">MP5</button>',
                '<button type="button" data-rt="weapon" data-weapon="AX50" style="padding:8px 12px;border-radius:3px;border:1px solid ' + t.btnBorder + ';background:' + t.btnBg + ';color:' + t.textPrimary + ';font-size:12px;font-weight:600;cursor:pointer;letter-spacing:0.04em;">AX-50</button>',
                '<button type="button" data-rt="weapon" data-weapon="X16" style="padding:8px 12px;border-radius:3px;border:1px solid ' + t.btnBorder + ';background:' + t.btnBg + ';color:' + t.textPrimary + ';font-size:12px;font-weight:600;cursor:pointer;letter-spacing:0.04em;">X16</button>',
                '<button type="button" data-rt="settings" style="padding:8px 14px;border-radius:3px;border:1px solid ' + t.btnBorder + ';background:transparent;color:' + t.textMuted + ';font-size:12px;font-weight:600;cursor:pointer;">設定</button>',
                '</div>',
                '<div style="background:' + t.subBarBg + ';border:1px solid ' + t.panelBorder + ';padding:5px 12px;border-radius:3px;font-size:11px;color:' + t.textMuted + ';letter-spacing:0.02em;">WASD 移動 · Shift 衝刺 · C 滑鏟/蹲下 · Space 跳躍 · 左鍵射擊 · 右鍵開鏡 · R 換彈 · 1-4 切槍</div>'
            ].join('');

            const gameOver = doc.createElement('div');
            gameOver.id = 'tw-gameover-overlay';
            gameOver.style.cssText = [
                'position:fixed',
                'inset:0',
                'z-index:760',
                'display:none',
                'align-items:center',
                'justify-content:center',
                'background:rgba(12, 10, 10, 0.78)',
                'backdrop-filter:blur(4px)',
                'font-family:system-ui,-apple-system,sans-serif',
                'color:' + t.textPrimary
            ].join(';');

            gameOver.innerHTML = [
                '<div style="width:min(380px,90vw);background:' + t.panelBg + ';border:1px solid ' + t.dangerBorder + ';border-radius:4px;padding:24px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,0.68);">',
                '<div style="font-size:11px;letter-spacing:0.16em;color:' + t.dangerText + ';font-weight:700;">COMBAT REPORT</div>',
                '<h2 style="margin:6px 0 14px;font-size:21px;font-weight:800;letter-spacing:0.06em;">OPERATOR DOWN</h2>',
                '<div style="display:flex;justify-content:space-around;background:' + t.subBarBg + ';border:1px solid ' + t.panelBorder + ';border-radius:3px;padding:10px;margin-bottom:18px;font-size:12px;color:' + t.textMuted + ';">',
                '<div>SCORE<br><strong style="font-size:16px;color:' + t.accentSand + ';" data-rt="final-score">0</strong></div>',
                '<div>KILLS<br><strong style="font-size:16px;color:' + t.accentOlive + ';" data-rt="final-kills">0</strong></div>',
                '<div>WAVE<br><strong style="font-size:16px;color:' + t.textPrimary + ';" data-rt="final-wave">1</strong></div>',
                '</div>',
                '<div style="display:flex;justify-content:center;gap:12px;">',
                '<button type="button" data-rt="retry" style="padding:9px 20px;border-radius:3px;border:1px solid ' + t.deployBorder + ';background:' + t.deployBg + ';color:' + t.deployText + ';font-weight:700;cursor:pointer;">再次作戰</button>',
                '<button type="button" data-rt="lobby" style="padding:9px 16px;border-radius:3px;border:1px solid ' + t.btnBorder + ';background:' + t.btnBg + ';color:' + t.textPrimary + ';font-weight:600;cursor:pointer;">返回大廳</button>',
                '</div>',
                '</div>'
            ].join('');

            const quickBar = doc.createElement('div');
            quickBar.id = 'tw-combat-quickbar';
            quickBar.style.cssText = [
                'position:fixed',
                'top:16px',
                'right:185px',
                'z-index:650',
                'display:none',
                'gap:8px',
                'font-family:system-ui,-apple-system,sans-serif'
            ].join(';');

            quickBar.innerHTML = [
                '<button type="button" data-rt="settings" style="padding:4px 10px;border-radius:3px;border:1px solid ' + t.btnBorder + ';background:' + t.panelBg + ';color:' + t.textPrimary + ';font-size:11px;cursor:pointer;">設定</button>',
                '<button type="button" data-rt="lobby" style="padding:4px 10px;border-radius:3px;border:1px solid ' + t.btnBorder + ';background:' + t.panelBg + ';color:' + t.textMuted + ';font-size:11px;cursor:pointer;">大廳</button>'
            ].join('');

            this._container.appendChild(lobby);
            this._container.appendChild(gameOver);
            this._container.appendChild(quickBar);

            this._lobbyOverlay = lobby;
            this._gameOverOverlay = gameOver;
            this._quickBar = quickBar;
        }

        _highlightWeaponButton(weaponId) {
            if (!this._lobbyOverlay) return;
            const buttons = this._lobbyOverlay.querySelectorAll('[data-rt="weapon"]');
            const t = TACTICAL_THEME;
            for (let i = 0; i < buttons.length; i = i + 1) {
                const btn = buttons[i];
                const isSelected = btn.dataset.weapon === weaponId;
                btn.style.background = isSelected ? t.btnActiveBg : t.btnBg;
                btn.style.borderColor = isSelected ? t.btnActiveBorder : t.btnBorder;
                btn.style.color = isSelected ? t.btnActiveText : t.textPrimary;
            }
        }

        _bindDomEvents(doc) {
            const handleActionClick = (ev) => {
                const btn = ev.target && ev.target.closest ? ev.target.closest('[data-rt]') : null;
                if (!btn) return;
                const action = btn.dataset.rt;

                if (action === 'start' || action === 'retry') {
                    this.startCombat();
                } else if (action === 'lobby') {
                    this.returnToLobby();
                } else if (action === 'settings') {
                    this.openSettings();
                } else if (action === 'weapon' && btn.dataset.weapon) {
                    this.equipWeapon(btn.dataset.weapon);
                }
            };

            const handleVisibilityChange = () => {
                if (doc.hidden && this.bootstrap && typeof this.bootstrap.setPaused === 'function') {
                    const phase = GameState && typeof GameState.get === 'function' ? GameState.get('phase', 'lobby') : 'lobby';
                    if (phase === 'combat') {
                        this.bootstrap.setPaused(true);
                    }
                } else if (!doc.hidden && this.bootstrap && typeof this.bootstrap.setPaused === 'function') {
                    this.bootstrap.setPaused(false);
                }
            };

            const handleWindowBlur = () => {
                if (this.bootstrap && typeof this.bootstrap.setPaused === 'function') {
                    const phase = GameState && typeof GameState.get === 'function' ? GameState.get('phase', 'lobby') : 'lobby';
                    if (phase === 'combat') {
                        this.bootstrap.setPaused(true);
                    }
                }
            };

            const handleWindowFocus = () => {
                if (this.bootstrap && typeof this.bootstrap.setPaused === 'function') {
                    this.bootstrap.setPaused(false);
                }
            };

            const handlePageHide = () => {
                this.dispose();
            };

            doc.addEventListener('click', handleActionClick);
            doc.addEventListener('visibilitychange', handleVisibilityChange);
            global.addEventListener('blur', handleWindowBlur);
            global.addEventListener('focus', handleWindowFocus);
            global.addEventListener('pagehide', handlePageHide);

            this._domListeners.push({ target: doc, name: 'click', fn: handleActionClick });
            this._domListeners.push({ target: doc, name: 'visibilitychange', fn: handleVisibilityChange });
            this._domListeners.push({ target: global, name: 'blur', fn: handleWindowBlur });
            this._domListeners.push({ target: global, name: 'focus', fn: handleWindowFocus });
            this._domListeners.push({ target: global, name: 'pagehide', fn: handlePageHide });
        }

        _bindBusEvents() {
            if (!EventBus || !Events) return;

            if (Events.WEAPON_EQUIP) {
                this._unsubscribers.push(
                    EventBus.on(Events.WEAPON_EQUIP, (payload) => {
                        const wId = payload && (payload.weaponId || payload.id);
                        if (wId) {
                            this._selectedWeaponId = wId;
                            this._highlightWeaponButton(wId);
                        }
                    })
                );
            }

            if (Events.GAME_START) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_START, () => {
                        this._syncOverlayForPhase('combat');
                    })
                );
            }

            if (Events.GAME_OVER) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_OVER, () => {
                        this._syncOverlayForPhase('gameover');
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, (payload) => {
                        const p = payload && payload.phase ? payload.phase : 'lobby';
                        this._syncOverlayForPhase(p);
                    })
                );
            }
        }

        _syncInputController(isCombat) {
            const ctrl = this._getInputController();
            if (!ctrl) return;

            if (typeof ctrl.init === 'function' && !ctrl.initialized) {
                ctrl.init();
            }

            if (typeof ctrl.setEnabled === 'function') {
                ctrl.setEnabled(Boolean(isCombat));
            } else {
                ctrl.enabled = Boolean(isCombat);
            }

            if (typeof ctrl.resetAllInputs === 'function' && !isCombat) {
                ctrl.resetAllInputs();
            }

            const mode = ctrl.touchControlsMode || 'auto';
            const canTouch =
                Boolean(ctrl.isTouchCapable) ||
                ctrl.activeInputMode === 'touch' ||
                ('ontouchstart' in global) ||
                (global.navigator && global.navigator.maxTouchPoints > 0);

            const shouldShowTouchUI = Boolean(isCombat) && mode !== 'off' && (mode === 'always' || canTouch);

            if (typeof ctrl.setTouchUIVisible === 'function') {
                ctrl.setTouchUIVisible(shouldShowTouchUI);
            } else if (ctrl.uiLayer && ctrl.uiLayer.classList) {
                ctrl.uiLayer.classList.toggle('tw-touch-visible', shouldShowTouchUI);
            }
        }

        _syncOverlayForPhase(phase) {
            const isLobby = phase === 'lobby' || phase === 'menu';
            const isGameOver = phase === 'gameover';
            const isCombat = phase === 'combat' || phase === 'playing';

            if (this._lobbyOverlay) {
                this._lobbyOverlay.style.display = isLobby ? 'flex' : 'none';
            }
            if (this._quickBar) {
                this._quickBar.style.display = isCombat ? 'flex' : 'none';
            }
            if (this._gameOverOverlay) {
                this._gameOverOverlay.style.display = isGameOver ? 'flex' : 'none';
                if (isGameOver) {
                    const raw = GameState && GameState.raw ? GameState.raw : {};
                    const match = raw.match || raw.wave || {};
                    const sEl = this._gameOverOverlay.querySelector('[data-rt="final-score"]');
                    const kEl = this._gameOverOverlay.querySelector('[data-rt="final-kills"]');
                    const wEl = this._gameOverOverlay.querySelector('[data-rt="final-wave"]');
                    if (sEl) sEl.textContent = String(Number(match.score || 0));
                    if (kEl) kEl.textContent = String(Number(match.kills || 0));
                    if (wEl) wEl.textContent = String(Number(match.wave || match.currentWave || 1));
                }
            }

            this._syncInputController(isCombat);
        }

        startCombat(waveNumber) {
            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch({ phase: 'combat' }, true);
            }
            if (GameState && typeof GameState.setPhase === 'function') {
                GameState.setPhase('combat');
            }

            if (this.bootstrap && typeof this.bootstrap.setPaused === 'function') {
                this.bootstrap.setPaused(false);
            }
            if (this.bootstrap && typeof this.bootstrap.startCombat === 'function') {
                this.bootstrap.startCombat(waveNumber || 1);
            }

            this._syncOverlayForPhase('combat');
            this._syncInputController(true);
        }

        returnToLobby() {
            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch({ phase: 'lobby' }, true);
            }

            if (this.bootstrap && typeof this.bootstrap.setPaused === 'function') {
                this.bootstrap.setPaused(false);
            }
            if (this.bootstrap && typeof this.bootstrap.returnToLobby === 'function') {
                this.bootstrap.returnToLobby();
            }

            this._syncOverlayForPhase('lobby');
            this._syncInputController(false);
        }

        openSettings() {
            if (TacticalWarfare.UiSettingsModal && typeof TacticalWarfare.UiSettingsModal.open === 'function') {
                TacticalWarfare.UiSettingsModal.open();
            }
        }

        equipWeapon(weaponId) {
            this._selectedWeaponId = weaponId;
            this._highlightWeaponButton(weaponId);

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('weapon', { currentId: weaponId }, true);
                GameState.patch('weapons', { activeId: weaponId }, true);
            }
            if (EventBus && Events.WEAPON_EQUIP) {
                EventBus.emit(Events.WEAPON_EQUIP, { weaponId: weaponId, id: weaponId });
            }
        }

        dispose() {
            this._syncInputController(false);

            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];

            for (let i = 0; i < this._domListeners.length; i = i + 1) {
                const item = this._domListeners[i];
                if (item && item.target && item.fn) {
                    item.target.removeEventListener(item.name, item.fn);
                }
            }
            this._domListeners = [];

            if (this.bootstrap && typeof this.bootstrap.dispose === 'function') {
                this.bootstrap.dispose();
            }

            if (this._lobbyOverlay && this._lobbyOverlay.parentNode) {
                this._lobbyOverlay.parentNode.removeChild(this._lobbyOverlay);
            }
            if (this._gameOverOverlay && this._gameOverOverlay.parentNode) {
                this._gameOverOverlay.parentNode.removeChild(this._gameOverOverlay);
            }
            if (this._quickBar && this._quickBar.parentNode) {
                this._quickBar.parentNode.removeChild(this._quickBar);
            }

            this._lobbyOverlay = null;
            this._gameOverOverlay = null;
            this._quickBar = null;
            this.initialized = false;
        }
    }

    const gameRuntimeInstance = new GameRuntime();

    const moduleExport = {
        GameRuntimeClass: GameRuntime,
        instance: gameRuntimeInstance
    };

    TacticalWarfare.GameRuntime = gameRuntimeInstance;
    TacticalWarfare.registerModule('38_game_runtime', moduleExport);

    const autoBoot = () => {
        if (!gameRuntimeInstance.initialized && global.document && global.document.body) {
            try {
                gameRuntimeInstance.init();
            } catch (err) {
                if (global.console && typeof global.console.error === 'function') {
                    global.console.error('[38_game_runtime] 自動啟動失敗：', err);
                }
            }
        }
    };

    if (global.document && global.document.readyState === 'loading') {
        global.document.addEventListener('DOMContentLoaded', autoBoot, { once: true });
    } else {
        autoBoot();
    }
})(window);
