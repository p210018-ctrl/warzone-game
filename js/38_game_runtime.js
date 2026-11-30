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
        backdropBg: 'linear-gradient(90deg, rgba(10, 12, 14, 0.86) 0%, rgba(10, 12, 14, 0.42) 55%, rgba(10, 12, 14, 0.72) 100%)',
        panelBg: 'rgba(17, 20, 23, 0.92)',
        cardBg: 'rgba(25, 29, 34, 0.88)',
        subBarBg: 'rgba(13, 16, 19, 0.86)',
        border: 'rgba(145, 155, 148, 0.24)',
        borderStrong: 'rgba(200, 162, 82, 0.55)',
        textPrimary: '#eceee9',
        textMuted: '#9ea59d',
        accentSand: '#c8a252',
        accentOlive: '#6f874b',
        deployBg: '#4c5c38',
        deployBorder: '#7c915c',
        deployText: '#f5f7f1',
        activeBg: '#594e32',
        activeBorder: '#c8a252',
        activeText: '#fbf7ec',
        dangerBg: 'rgba(140, 42, 36, 0.25)',
        dangerBorder: 'rgba(205, 82, 74, 0.55)',
        dangerText: '#e6847d'
    });

    const WEAPON_LIST = Object.freeze([
        { id: 'M4A1', label: 'M4A1', role: '突擊步槍 · ASSAULT RIFLE' },
        { id: 'MP5', label: 'MP5', role: '衝鋒槍 · SUBMACHINE GUN' },
        { id: 'AX50', label: 'AX-50', role: '狙擊步槍 · SNIPER RIFLE' },
        { id: 'X16', label: 'X16', role: '戰術手槍 · SIDEARM' }
    ]);

    const OPTIC_OPTIONS = Object.freeze([
        { id: 'red_dot', label: '紅點瞄準鏡 (1x)' },
        { id: 'sniper_scope', label: '狙擊倍鏡 (3.8x)' },
        { id: 'none', label: '卸除瞄具' }
    ]);

    const LASER_OPTIONS = Object.freeze([
        { id: 'laser_box', label: '激光鐳射盒' },
        { id: 'none', label: '卸除雷射' }
    ]);

    const MAP_OPTIONS = Object.freeze([
        { id: 'tactical_depot', name: '戰術倉庫 TACTICAL DEPOT', desc: '室內外掩體交錯、爆裂桶與補給點配置完整，適合波次生存作戰。' },
        { id: 'firing_range', name: '實彈靶場 FIRING RANGE', desc: '專注測試槍枝後座力、開鏡倍率、瞄具與雷射落點。' },
        { id: 'outpost_ridge', name: '前線哨站 OUTPOST RIDGE', desc: '中遠距視線開闊，適合狙擊步槍與側翼包抄測試。' }
    ]);

    const OPERATOR_OPTIONS = Object.freeze([
        { id: 'ghost_recon', name: '幽靈斥候 RECON-01', gear: '輕量戰術背心 · 高機動反應' },
        { id: 'iron_vanguard', name: '鋼鐵先鋒 VANGUARD-04', gear: '強化防彈插板 · 穩健火力壓制' },
        { id: 'night_marksman', name: '夜影狙擊 MARKSMAN-07', gear: '偽裝披風 · 精準瞄準穩定' }
    ]);

    class GameRuntime {
        constructor() {
            this.initialized = false;
            this.bootstrap = null;

            this._container = null;
            this._lobbyOverlay = null;
            this._gameOverOverlay = null;
            this._quickBar = null;

            this._activeTab = 'home';
            this._selectedWeaponId = 'M4A1';
            this._selectedMapId = 'tactical_depot';
            this._selectedOperatorId = 'ghost_recon';
            this._isRangeMode = false;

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

        _getCurrentWeaponAttachments(weaponId) {
            const wId = weaponId || this._selectedWeaponId || 'M4A1';
            if (GameState && typeof GameState.getWeaponAttachments === 'function') {
                return GameState.getWeaponAttachments(wId);
            }
            const opticsMod = TacticalWarfare.WeaponOpticsLaser;
            if (opticsMod && typeof opticsMod.getAttachments === 'function') {
                return opticsMod.getAttachments(wId);
            }
            return { optic: null, laser: null };
        }

        _syncStateFromStore() {
            if (!GameState || typeof GameState.get !== 'function') return;
            this._selectedWeaponId = GameState.get('weapon.currentId', null)
                || GameState.get('weapons.activeId', null)
                || this._selectedWeaponId
                || 'M4A1';
            this._selectedMapId = GameState.get('world.mapId', null)
                || this._selectedMapId
                || 'tactical_depot';
            this._selectedOperatorId = GameState.get('player.operatorId', null)
                || this._selectedOperatorId
                || 'ghost_recon';
        }

        init(options) {
            const opts = options || {};
            const doc = global.document;
            this._container = opts.container || (doc ? doc.body : null);
            this.bootstrap = opts.bootstrap || TacticalWarfare.MainBootstrap || null;

            this._syncStateFromStore();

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

            this._renderLobbyUI();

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
                'inset:0',
                'z-index:900',
                'display:flex',
                'flex-direction:column',
                'justify-content:space-between',
                'padding:24px 32px',
                'background:' + t.backdropBg,
                'pointer-events:auto',
                'font-family:system-ui,-apple-system,sans-serif',
                'color:' + t.textPrimary,
                'box-sizing:border-box'
            ].join(';');

            lobby.innerHTML = [
                '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;">',
                '<div>',
                '<div style="font-size:11px;letter-spacing:0.22em;color:' + t.accentSand + ';font-weight:700;">TACTICAL WARFARE // COMMAND LOBBY</div>',
                '<h1 style="margin:4px 0 0;font-size:28px;font-weight:800;letter-spacing:0.06em;">戰術指揮大廳</h1>',
                '</div>',
                '<div data-rt="lobby-status-pill" style="background:' + t.panelBg + ';border:1px solid ' + t.border + ';border-radius:4px;padding:8px 14px;font-size:12px;color:' + t.textMuted + ';backdrop-filter:blur(8px);"></div>',
                '</div>',

                '<div style="display:grid;grid-template-columns:minmax(220px,280px) minmax(300px,1fr) minmax(240px,300px);gap:18px;align-items:stretch;margin:auto 0;max-height:72vh;">',

                '<nav style="display:flex;flex-direction:column;gap:8px;background:' + t.panelBg + ';border:1px solid ' + t.border + ';border-radius:6px;padding:14px;backdrop-filter:blur(8px);">',
                '<button type="button" data-rt="start" style="padding:12px 16px;border-radius:4px;border:1px solid ' + t.deployBorder + ';background:' + t.deployBg + ';color:' + t.deployText + ';font-size:14px;font-weight:800;cursor:pointer;letter-spacing:0.08em;text-align:left;">▶ 進入遊戲 / 開始作戰</button>',
                '<button type="button" data-rt="range" style="padding:11px 16px;border-radius:4px;border:1px solid ' + t.borderStrong + ';background:' + t.cardBg + ';color:' + t.accentSand + ';font-size:13px;font-weight:700;cursor:pointer;text-align:left;">◎ 進入靶場 (FIRING RANGE)</button>',
                '<div style="height:1px;background:' + t.border + ';margin:4px 0;"></div>',
                '<button type="button" data-rt="tab" data-tab="home" style="padding:10px 14px;border-radius:4px;border:1px solid ' + t.border + ';background:' + t.cardBg + ';color:' + t.textPrimary + ';font-size:13px;font-weight:600;cursor:pointer;text-align:left;">大廳總覽</button>',
                '<button type="button" data-rt="tab" data-tab="gunsmith" style="padding:10px 14px;border-radius:4px;border:1px solid ' + t.border + ';background:' + t.cardBg + ';color:' + t.textPrimary + ';font-size:13px;font-weight:600;cursor:pointer;text-align:left;">槍匠系統 (GUNSMITH)</button>',
                '<button type="button" data-rt="tab" data-tab="maps" style="padding:10px 14px;border-radius:4px;border:1px solid ' + t.border + ';background:' + t.cardBg + ';color:' + t.textPrimary + ';font-size:13px;font-weight:600;cursor:pointer;text-align:left;">地圖選擇 (MAP SELECT)</button>',
                '<button type="button" data-rt="tab" data-tab="operator" style="padding:10px 14px;border-radius:4px;border:1px solid ' + t.border + ';background:' + t.cardBg + ';color:' + t.textPrimary + ';font-size:13px;font-weight:600;cursor:pointer;text-align:left;">角色選單 (OPERATOR)</button>',
                '<button type="button" data-rt="settings" style="padding:10px 14px;border-radius:4px;border:1px solid ' + t.border + ';background:' + t.cardBg + ';color:' + t.textPrimary + ';font-size:13px;font-weight:600;cursor:pointer;text-align:left;">系統設定 (SETTINGS)</button>',
                '</nav>',

                '<section data-rt="panel-stage" style="background:' + t.panelBg + ';border:1px solid ' + t.border + ';border-radius:6px;padding:20px;overflow-y:auto;backdrop-filter:blur(8px);"></section>',

                '<aside data-rt="loadout-summary" style="background:' + t.panelBg + ';border:1px solid ' + t.border + ';border-radius:6px;padding:18px;display:flex;flex-direction:column;justify-content:space-between;backdrop-filter:blur(8px);"></aside>',

                '</div>',

                '<div style="background:' + t.subBarBg + ';border:1px solid ' + t.border + ';padding:7px 14px;border-radius:4px;font-size:11px;color:' + t.textMuted + ';letter-spacing:0.03em;text-align:center;">WASD 移動 · Shift 衝刺 · C 滑鏟/蹲下 · Space 跳躍 · 左鍵射擊 · 右鍵開鏡 · R 換彈 · 1-4 切槍</div>'
            ].join('');

            const gameOver = doc.createElement('div');
            gameOver.id = 'tw-gameover-overlay';
            gameOver.style.cssText = [
                'position:fixed',
                'inset:0',
                'z-index:960',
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
                '<div style="display:flex;justify-content:space-around;background:' + t.subBarBg + ';border:1px solid ' + t.border + ';border-radius:3px;padding:10px;margin-bottom:18px;font-size:12px;color:' + t.textMuted + ';">',
                '<div>SCORE<br><strong style="font-size:16px;color:' + t.accentSand + ';" data-rt="final-score">0</strong></div>',
                '<div>KILLS<br><strong style="font-size:16px;color:' + t.accentOlive + ';" data-rt="final-kills">0</strong></div>',
                '<div>WAVE<br><strong style="font-size:16px;color:' + t.textPrimary + ';" data-rt="final-wave">1</strong></div>',
                '</div>',
                '<div style="display:flex;justify-content:center;gap:12px;">',
                '<button type="button" data-rt="retry" style="padding:9px 20px;border-radius:3px;border:1px solid ' + t.deployBorder + ';background:' + t.deployBg + ';color:' + t.deployText + ';font-weight:700;cursor:pointer;">再次作戰</button>',
                '<button type="button" data-rt="lobby" style="padding:9px 16px;border-radius:3px;border:1px solid ' + t.border + ';background:' + t.cardBg + ';color:' + t.textPrimary + ';font-weight:600;cursor:pointer;">返回大廳</button>',
                '</div>',
                '</div>'
            ].join('');

            const quickBar = doc.createElement('div');
            quickBar.id = 'tw-combat-quickbar';
            quickBar.style.cssText = [
                'position:fixed',
                'top:16px',
                'right:185px',
                'z-index:850',
                'display:none',
                'gap:8px',
                'font-family:system-ui,-apple-system,sans-serif'
            ].join(';');

            quickBar.innerHTML = [
                '<button type="button" data-rt="settings" style="padding:4px 10px;border-radius:3px;border:1px solid ' + t.border + ';background:' + t.panelBg + ';color:' + t.textPrimary + ';font-size:11px;cursor:pointer;">設定</button>',
                '<button type="button" data-rt="lobby" style="padding:4px 10px;border-radius:3px;border:1px solid ' + t.border + ';background:' + t.panelBg + ';color:' + t.textMuted + ';font-size:11px;cursor:pointer;">大廳</button>'
            ].join('');

            this._container.appendChild(lobby);
            this._container.appendChild(gameOver);
            this._container.appendChild(quickBar);

            this._lobbyOverlay = lobby;
            this._gameOverOverlay = gameOver;
            this._quickBar = quickBar;
        }

        _renderLobbyUI() {
            if (!this._lobbyOverlay) return;
            const t = TACTICAL_THEME;

            const tabButtons = this._lobbyOverlay.querySelectorAll('[data-rt="tab"]');
            for (let i = 0; i < tabButtons.length; i = i + 1) {
                const btn = tabButtons[i];
                const isActive = btn.dataset.tab === this._activeTab;
                btn.style.background = isActive ? t.activeBg : t.cardBg;
                btn.style.borderColor = isActive ? t.activeBorder : t.border;
                btn.style.color = isActive ? t.activeText : t.textPrimary;
            }

            const mapObj = MAP_OPTIONS.find((m) => m.id === this._selectedMapId) || MAP_OPTIONS[0];
            const opObj = OPERATOR_OPTIONS.find((o) => o.id === this._selectedOperatorId) || OPERATOR_OPTIONS[0];
            const att = this._getCurrentWeaponAttachments(this._selectedWeaponId);

            const statusPill = this._lobbyOverlay.querySelector('[data-rt="lobby-status-pill"]');
            if (statusPill) {
                statusPill.innerHTML = '武器: <strong style="color:' + t.accentSand + ';">' + this._selectedWeaponId + '</strong> · 地圖: <strong style="color:' + t.textPrimary + ';">' + mapObj.name.split(' ')[0] + '</strong> · 幹員: <strong style="color:' + t.accentOlive + ';">' + opObj.name.split(' ')[0] + '</strong>';
            }

            const stage = this._lobbyOverlay.querySelector('[data-rt="panel-stage"]');
            if (stage) {
                stage.innerHTML = this._buildStageHtml(this._activeTab, att, mapObj, opObj);
            }

            const summary = this._lobbyOverlay.querySelector('[data-rt="loadout-summary"]');
            if (summary) {
                const opticLabel = att.optic && att.optic !== 'none' ? att.optic : '無瞄具';
                const laserLabel = att.laser && att.laser !== 'none' ? att.laser : '無雷射';
                summary.innerHTML = [
                    '<div>',
                    '<div style="font-size:11px;letter-spacing:0.14em;color:' + t.accentSand + ';font-weight:700;margin-bottom:10px;">CURRENT LOADOUT</div>',
                    '<div style="background:' + t.cardBg + ';border:1px solid ' + t.border + ';border-radius:4px;padding:12px;margin-bottom:10px;">',
                    '<div style="font-size:11px;color:' + t.textMuted + ';">主選武器</div>',
                    '<div style="font-size:18px;font-weight:800;color:' + t.textPrimary + ';margin:2px 0 8px;">' + this._selectedWeaponId + '</div>',
                    '<div style="font-size:12px;color:' + t.textMuted + ';">瞄具槽位：<span style="color:' + t.textPrimary + ';">' + opticLabel + '</span></div>',
                    '<div style="font-size:12px;color:' + t.textMuted + ';margin-top:4px;">雷射槽位：<span style="color:' + t.textPrimary + ';">' + laserLabel + '</span></div>',
                    '</div>',
                    '<div style="background:' + t.cardBg + ';border:1px solid ' + t.border + ';border-radius:4px;padding:12px;margin-bottom:10px;">',
                    '<div style="font-size:11px;color:' + t.textMuted + ';">作戰地圖</div>',
                    '<div style="font-size:13px;font-weight:700;color:' + t.textPrimary + ';margin-top:3px;">' + mapObj.name + '</div>',
                    '</div>',
                    '<div style="background:' + t.cardBg + ';border:1px solid ' + t.border + ';border-radius:4px;padding:12px;">',
                    '<div style="font-size:11px;color:' + t.textMuted + ';">出戰幹員</div>',
                    '<div style="font-size:13px;font-weight:700;color:' + t.accentOlive + ';margin-top:3px;">' + opObj.name + '</div>',
                    '</div>',
                    '</div>',
                    '<button type="button" data-rt="start" style="margin-top:14px;width:100%;padding:11px;border-radius:4px;border:1px solid ' + t.deployBorder + ';background:' + t.deployBg + ';color:' + t.deployText + ';font-size:13px;font-weight:800;cursor:pointer;letter-spacing:0.06em;">立即投入戰場</button>'
                ].join('');
            }
        }

        _buildStageHtml(tab, att, mapObj, opObj) {
            const t = TACTICAL_THEME;

            if (tab === 'gunsmith') {
                const weaponCards = WEAPON_LIST.map((w) => {
                    const active = w.id === this._selectedWeaponId;
                    return '<button type="button" data-rt="weapon" data-weapon="' + w.id + '" style="padding:10px 12px;border-radius:4px;border:1px solid ' + (active ? t.activeBorder : t.border) + ';background:' + (active ? t.activeBg : t.cardBg) + ';color:' + (active ? t.activeText : t.textPrimary) + ';text-align:left;cursor:pointer;">' +
                        '<div style="font-weight:800;font-size:13px;">' + w.label + '</div>' +
                        '<div style="font-size:10px;color:' + t.textMuted + ';margin-top:2px;">' + w.role + '</div>' +
                        '</button>';
                }).join('');

                const currentOptic = att.optic || 'none';
                const currentLaser = att.laser || 'none';

                const opticBtns = OPTIC_OPTIONS.map((opt) => {
                    const active = currentOptic === opt.id;
                    return '<button type="button" data-rt="attachment" data-slot="optic" data-att="' + opt.id + '" style="padding:9px 12px;border-radius:4px;border:1px solid ' + (active ? t.activeBorder : t.border) + ';background:' + (active ? t.activeBg : t.cardBg) + ';color:' + (active ? t.activeText : t.textPrimary) + ';font-size:12px;font-weight:600;cursor:pointer;">' + opt.label + '</button>';
                }).join('');

                const laserBtns = LASER_OPTIONS.map((opt) => {
                    const active = currentLaser === opt.id;
                    return '<button type="button" data-rt="attachment" data-slot="laser" data-att="' + opt.id + '" style="padding:9px 12px;border-radius:4px;border:1px solid ' + (active ? t.activeBorder : t.border) + ';background:' + (active ? t.activeBg : t.cardBg) + ';color:' + (active ? t.activeText : t.textPrimary) + ';font-size:12px;font-weight:600;cursor:pointer;">' + opt.label + '</button>';
                }).join('');

                return [
                    '<div style="font-size:12px;letter-spacing:0.14em;color:' + t.accentSand + ';font-weight:700;margin-bottom:6px;">GUNSMITH // 槍匠改裝</div>',
                    '<h2 style="margin:0 0 14px;font-size:20px;font-weight:800;">選擇武器與裝卸配件（' + this._selectedWeaponId + '）</h2>',
                    '<div style="font-size:12px;color:' + t.textMuted + ';margin-bottom:8px;">1. 選擇武器</div>',
                    '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:16px;">' + weaponCards + '</div>',
                    '<div style="font-size:12px;color:' + t.textMuted + ';margin-bottom:8px;">2. 瞄具槽位（OPTIC）</div>',
                    '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px;">' + opticBtns + '</div>',
                    '<div style="font-size:12px;color:' + t.textMuted + ';margin-bottom:8px;">3. 雷射槽位（LASER）</div>',
                    '<div style="display:flex;flex-wrap:wrap;gap:8px;">' + laserBtns + '</div>'
                ].join('');
            }

            if (tab === 'maps') {
                const cards = MAP_OPTIONS.map((m) => {
                    const active = m.id === this._selectedMapId;
                    return '<button type="button" data-rt="map" data-map="' + m.id + '" style="width:100%;padding:14px;border-radius:4px;border:1px solid ' + (active ? t.activeBorder : t.border) + ';background:' + (active ? t.activeBg : t.cardBg) + ';color:' + t.textPrimary + ';text-align:left;cursor:pointer;margin-bottom:10px;">' +
                        '<div style="display:flex;justify-content:space-between;align-items:center;">' +
                        '<strong style="font-size:14px;color:' + (active ? t.accentSand : t.textPrimary) + ';">' + m.name + '</strong>' +
                        '<span style="font-size:11px;color:' + (active ? t.accentOlive : t.textMuted) + ';">' + (active ? '已選定' : '選擇') + '</span>' +
                        '</div>' +
                        '<div style="font-size:12px;color:' + t.textMuted + ';margin-top:6px;">' + m.desc + '</div>' +
                        '</button>';
                }).join('');

                return [
                    '<div style="font-size:12px;letter-spacing:0.14em;color:' + t.accentSand + ';font-weight:700;margin-bottom:6px;">MAP SELECT // 作戰區域</div>',
                    '<h2 style="margin:0 0 14px;font-size:20px;font-weight:800;">選擇地圖或靶場</h2>',
                    cards
                ].join('');
            }

            if (tab === 'operator') {
                const cards = OPERATOR_OPTIONS.map((o) => {
                    const active = o.id === this._selectedOperatorId;
                    return '<button type="button" data-rt="operator" data-operator="' + o.id + '" style="width:100%;padding:14px;border-radius:4px;border:1px solid ' + (active ? t.activeBorder : t.border) + ';background:' + (active ? t.activeBg : t.cardBg) + ';color:' + t.textPrimary + ';text-align:left;cursor:pointer;margin-bottom:10px;">' +
                        '<div style="display:flex;justify-content:space-between;align-items:center;">' +
                        '<strong style="font-size:14px;color:' + (active ? t.accentSand : t.textPrimary) + ';">' + o.name + '</strong>' +
                        '<span style="font-size:11px;color:' + (active ? t.accentOlive : t.textMuted) + ';">' + (active ? '出戰中' : '切換') + '</span>' +
                        '</div>' +
                        '<div style="font-size:12px;color:' + t.textMuted + ';margin-top:6px;">' + o.gear + '</div>' +
                        '</button>';
                }).join('');

                return [
                    '<div style="font-size:12px;letter-spacing:0.14em;color:' + t.accentSand + ';font-weight:700;margin-bottom:6px;">OPERATOR // 角色選單</div>',
                    '<h2 style="margin:0 0 14px;font-size:20px;font-weight:800;">選擇戰術幹員</h2>',
                    cards
                ].join('');
            }

            const quickWeapons = WEAPON_LIST.map((w) => {
                const active = w.id === this._selectedWeaponId;
                return '<button type="button" data-rt="weapon" data-weapon="' + w.id + '" style="padding:8px 12px;border-radius:4px;border:1px solid ' + (active ? t.activeBorder : t.border) + ';background:' + (active ? t.activeBg : t.cardBg) + ';color:' + (active ? t.activeText : t.textPrimary) + ';font-size:12px;font-weight:700;cursor:pointer;">' + w.label + '</button>';
            }).join('');

            return [
                '<div style="font-size:12px;letter-spacing:0.14em;color:' + t.accentSand + ';font-weight:700;margin-bottom:6px;">LOBBY BRIEFING // 出擊前準備</div>',
                '<h2 style="margin:0 0 12px;font-size:20px;font-weight:800;">快速配置與出擊</h2>',
                '<p style="margin:0 0 16px;font-size:13px;color:' + t.textMuted + ';line-height:1.6;">可在左側切換「槍匠系統」裝卸瞄具與雷射、「地圖選擇」切換區域、「角色選單」更換幹員，或直接進入靶場與戰場。</p>',
                '<div style="font-size:12px;color:' + t.textMuted + ';margin-bottom:8px;">快速切換武器</div>',
                '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:18px;">' + quickWeapons + '</div>',
                '<div style="display:flex;flex-wrap:wrap;gap:10px;">',
                '<button type="button" data-rt="tab" data-tab="gunsmith" style="padding:9px 14px;border-radius:4px;border:1px solid ' + t.borderStrong + ';background:' + t.cardBg + ';color:' + t.accentSand + ';font-size:12px;font-weight:700;cursor:pointer;">前往槍匠系統</button>',
                '<button type="button" data-rt="range" style="padding:9px 14px;border-radius:4px;border:1px solid ' + t.border + ';background:' + t.cardBg + ';color:' + t.textPrimary + ';font-size:12px;font-weight:700;cursor:pointer;">前往靶場測試</button>',
                '<button type="button" data-rt="tab" data-tab="maps" style="padding:9px 14px;border-radius:4px;border:1px solid ' + t.border + ';background:' + t.cardBg + ';color:' + t.textPrimary + ';font-size:12px;font-weight:700;cursor:pointer;">切換地圖（目前：' + mapObj.name.split(' ')[0] + '）</button>',
                '</div>'
            ].join('');
        }

        _bindDomEvents(doc) {
            const handleCaptureDeployClick = (ev) => {
                const target = ev.target;
                if (!target) return;
                if (this._lobbyOverlay && this._lobbyOverlay.contains(target)) return;
                if (this._gameOverOverlay && this._gameOverOverlay.contains(target)) return;
                const btn = target.closest ? target.closest('button, [role="button"]') : null;
                if (!btn) return;
                const txt = (btn.textContent || '').trim();
                if (txt.indexOf('投入戰場') !== -1 || txt.indexOf('DEPLOY') !== -1) {
                    ev.preventDefault();
                    ev.stopImmediatePropagation();
                    this._activeTab = 'home';
                    this.returnToLobby();
                }
            };

            const handleActionClick = (ev) => {
                const btn = ev.target && ev.target.closest ? ev.target.closest('[data-rt]') : null;
                if (!btn) return;
                const action = btn.dataset.rt;

                if (action === 'start' || action === 'retry') {
                    this._isRangeMode = false;
                    this.startCombat(1);
                } else if (action === 'range') {
                    this._isRangeMode = true;
                    this.selectMap('firing_range', true);
                    this.startCombat(1, { isFiringRange: true, mapId: 'firing_range' });
                } else if (action === 'lobby') {
                    this._isRangeMode = false;
                    this.returnToLobby();
                } else if (action === 'settings') {
                    this.openSettings();
                } else if (action === 'tab' && btn.dataset.tab) {
                    this._activeTab = btn.dataset.tab;
                    this._renderLobbyUI();
                } else if (action === 'weapon' && btn.dataset.weapon) {
                    this.equipWeapon(btn.dataset.weapon);
                } else if (action === 'attachment' && btn.dataset.slot && btn.dataset.att) {
                    this.setAttachment(this._selectedWeaponId, btn.dataset.slot, btn.dataset.att);
                } else if (action === 'map' && btn.dataset.map) {
                    this.selectMap(btn.dataset.map, false);
                } else if (action === 'operator' && btn.dataset.operator) {
                    this.selectOperator(btn.dataset.operator);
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

            doc.addEventListener('click', handleCaptureDeployClick, true);
            doc.addEventListener('click', handleActionClick);
            doc.addEventListener('visibilitychange', handleVisibilityChange);
            global.addEventListener('blur', handleWindowBlur);
            global.addEventListener('focus', handleWindowFocus);
            global.addEventListener('pagehide', handlePageHide);

            this._domListeners.push({ target: doc, name: 'click', fn: handleCaptureDeployClick, capture: true });
            this._domListeners.push({ target: doc, name: 'click', fn: handleActionClick, capture: false });
            this._domListeners.push({ target: doc, name: 'visibilitychange', fn: handleVisibilityChange, capture: false });
            this._domListeners.push({ target: global, name: 'blur', fn: handleWindowBlur, capture: false });
            this._domListeners.push({ target: global, name: 'focus', fn: handleWindowFocus, capture: false });
            this._domListeners.push({ target: global, name: 'pagehide', fn: handlePageHide, capture: false });
        }

        _bindBusEvents() {
            if (!EventBus || !Events) return;

            if (Events.WEAPON_EQUIP) {
                this._unsubscribers.push(
                    EventBus.on(Events.WEAPON_EQUIP, (payload) => {
                        const wId = payload && (payload.weaponId || payload.id);
                        if (wId) {
                            this._selectedWeaponId = wId;
                            this._renderLobbyUI();
                        }
                    })
                );
            }

            if (Events.GUNSMITH_ATTACHMENT_CHANGE) {
                this._unsubscribers.push(
                    EventBus.on(Events.GUNSMITH_ATTACHMENT_CHANGE, () => {
                        this._renderLobbyUI();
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
                if (isLobby) {
                    this._renderLobbyUI();
                }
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

        startCombat(waveNumber, opts) {
            const cfg = Object.assign({
                isFiringRange: this._isRangeMode,
                mapId: this._selectedMapId
            }, opts || {});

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
                this.bootstrap.startCombat(waveNumber || 1, cfg);
            }

            this._syncOverlayForPhase('combat');
            this._syncInputController(true);
        }

        returnToLobby() {
            this._isRangeMode = false;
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

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('weapon', { currentId: weaponId }, true);
                GameState.patch('weapons', { activeId: weaponId }, true);
                if (typeof GameState.getWeaponAttachments === 'function') {
                    const att = GameState.getWeaponAttachments(weaponId);
                    GameState.patch('gunsmith', { optic: att.optic, laser: att.laser }, true);
                }
            }
            if (EventBus && Events.WEAPON_EQUIP) {
                EventBus.emit(Events.WEAPON_EQUIP, { weaponId: weaponId, id: weaponId });
            }
            this._renderLobbyUI();
        }

        setAttachment(weaponId, slotName, attachmentId) {
            const wId = weaponId || this._selectedWeaponId || 'M4A1';
            const nextVal = attachmentId === 'none' ? null : attachmentId;

            if (GameState && typeof GameState.setWeaponAttachment === 'function') {
                GameState.setWeaponAttachment(wId, slotName, nextVal);
            } else if (GameState && typeof GameState.patch === 'function') {
                const patchObj = {};
                patchObj[slotName] = nextVal;
                GameState.patch('gunsmith', patchObj, false);
            }

            const opticsMod = TacticalWarfare.WeaponOpticsLaser;
            if (opticsMod && typeof opticsMod.setSlotAttachment === 'function') {
                opticsMod.setSlotAttachment(wId, slotName, nextVal);
            }

            if (EventBus && Events.GUNSMITH_ATTACHMENT_CHANGE) {
                EventBus.emit(Events.GUNSMITH_ATTACHMENT_CHANGE, {
                    weaponId: wId,
                    slot: slotName,
                    attachmentId: nextVal
                });
            }

            this._renderLobbyUI();
        }

        selectMap(mapId, silentRender) {
            if (!mapId) return;
            this._selectedMapId = mapId;
            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('world', { mapId: mapId }, true);
            }
            if (!silentRender) {
                this._renderLobbyUI();
            }
        }

        selectOperator(operatorId) {
            if (!operatorId) return;
            this._selectedOperatorId = operatorId;
            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('player', { operatorId: operatorId }, true);
            }
            this._renderLobbyUI();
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
                    item.target.removeEventListener(item.name, item.fn, Boolean(item.capture));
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
