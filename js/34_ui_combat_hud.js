/**
 * ============================================================================
 * 34_ui_combat_hud.js
 * 戰術作戰 HUD 介面、動態準星、命中回饋、戰術雷達與自定義 UI 控制器
 * ============================================================================
 */
(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('34_ui_combat_hud.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    function clamp(val, minVal, maxVal) {
        if (val < minVal) {
            return minVal;
        }
        if (val > maxVal) {
            return maxVal;
        }
        return val;
    }

    class UiCombatHud {
        constructor() {
            this.initialized = false;
            this.visible = false;

            this._container = null;
            this._rootEl = null;
            this._els = {};

            this._hitMarkerTimer = 0;
            this._hitMarkerHeadshot = false;
            this._damageFlashTimer = 0;
            this._unsubscribers = [];
        }

        init(options) {
            const opts = options || {};
            const doc = global.document;
            this._container = opts.container || (doc ? doc.body : null);

            if (doc && this._container && !this._rootEl) {
                this._buildDom(doc);
                this._bindHudControls(doc);
            }

            const phase = GameState && typeof GameState.get === 'function'
                ? GameState.get('phase', 'lobby')
                : 'lobby';
            this.setVisible(typeof opts.visible === 'boolean' ? opts.visible : (phase === 'combat' || phase === 'playing'));

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.applyElementLayouts === 'function') {
                TacticalWarfare.UiHudCustomizer.applyElementLayouts();
            }

            this._syncFromState();
            return this;
        }

        _buildDom(doc) {
            const root = doc.createElement('div');
            root.id = 'tw-combat-hud-root';
            root.style.cssText = [
                'position:fixed',
                'inset:0',
                'z-index:500',
                'pointer-events:none',
                'display:none',
                'font-family:system-ui,-apple-system,sans-serif',
                'color:#e6edf3',
                'user-select:none'
            ].join(';');

            root.innerHTML = [
                // 受擊紅暈遮罩
                '<div data-hud="damage-vignette" style="position:fixed;inset:0;opacity:0;transition:opacity 0.08s ease;background:radial-gradient(circle,transparent 52%,rgba(220,38,38,0.52) 100%);"></div>',

                // 左上：戰術雷達
                '<div data-hud="radar-box" data-custom-ui="hud_radar" style="position:fixed;top:16px;left:16px;width:136px;height:136px;border-radius:50%;background:rgba(10,16,24,0.72);border:1.5px solid rgba(56,239,125,0.45);overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,0.45);pointer-events:auto;">',
                '<canvas data-hud="radar-canvas" width="136" height="136" style="width:100%;height:100%;display:block;"></canvas>',
                '</div>',

                // 右上：波次與擊殺分數
                '<div data-hud="wave-box" data-custom-ui="hud_wave" style="position:fixed;top:16px;right:18px;text-align:right;background:rgba(10,16,24,0.68);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:8px 14px;pointer-events:auto;">',
                '<div style="font-size:11px;letter-spacing:0.08em;color:#94a3b8;">WAVE & SCORE</div>',
                '<div style="font-size:16px;font-weight:700;margin-top:2px;">W-<span data-hud="wave-num">1</span> · <span style="color:#f59e0b;" data-hud="score-num">0</span> PTS</div>',
                '<div style="font-size:11px;color:#cbd5e1;margin-top:2px;">HOSTILES: <span data-hud="enemy-count">0</span></div>',
                '<div style="font-size:10px;color:#38bdf8;margin-top:2px;">STANCE: <span data-hud="stance-val">STAND</span></div>',
                '</div>',

                // 中央：動態準星與命中標記
                '<div data-hud="crosshair-wrap" style="position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:80px;height:80px;">',
                '<div data-hud="ch-top" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-100%);"></div>',
                '<div data-hud="ch-bottom" style="position:absolute;left:50%;top:50%;transform:translate(-50%,0);"></div>',
                '<div data-hud="ch-left" style="position:absolute;left:50%;top:50%;transform:translate(-100%,-50%);"></div>',
                '<div data-hud="ch-right" style="position:absolute;left:50%;top:50%;transform:translate(0,-50%);"></div>',
                '<div data-hud="ch-center" style="position:absolute;left:50%;top:50%;width:3px;height:3px;border-radius:50%;transform:translate(-50%,-50%);"></div>',
                '<div data-hud="hitmarker" style="position:absolute;left:50%;top:50%;width:22px;height:22px;transform:translate(-50%,-50%) rotate(45deg);opacity:0;border:2px solid #ffffff;box-sizing:border-box;"></div>',
                '</div>',

                // 左下：生命值與護甲
                '<div data-hud="vitals-box" data-custom-ui="hud_vitals" style="position:fixed;bottom:18px;left:18px;width:240px;background:rgba(10,16,24,0.72);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:10px 14px;pointer-events:auto;">',
                '<div style="display:flex;justify-content:space-between;font-size:11px;color:#93c5fd;margin-bottom:3px;"><span>ARMOR</span><span data-hud="armor-val">100</span></div>',
                '<div style="height:6px;background:rgba(255,255,255,0.12);border-radius:3px;overflow:hidden;margin-bottom:8px;"><div data-hud="armor-bar" style="height:100%;width:100%;background:#38bdf8;transition:width 0.12s ease;"></div></div>',
                '<div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;color:#86efac;margin-bottom:3px;"><span>HP</span><span data-hud="hp-val">100</span></div>',
                '<div style="height:8px;background:rgba(255,255,255,0.12);border-radius:4px;overflow:hidden;"><div data-hud="hp-bar" style="height:100%;width:100%;background:#22c55e;transition:width 0.12s ease;"></div></div>',
                '</div>',

                // 姿態與自定義 UI 快捷列
                '<div data-hud="stance-bar" data-custom-ui="hud_stance_bar" style="position:fixed;bottom:126px;right:18px;display:flex;gap:6px;flex-wrap:wrap;max-width:290px;justify-content:flex-end;pointer-events:auto;">',
                '<button type="button" data-action="jump" style="background:rgba(15,23,42,0.82);color:#f8fafc;border:1px solid rgba(148,163,184,0.35);border-radius:6px;padding:6px 10px;font-size:11px;font-weight:700;cursor:pointer;">JUMP</button>',
                '<button type="button" data-action="crouchToggle" style="background:rgba(15,23,42,0.82);color:#f8fafc;border:1px solid rgba(148,163,184,0.35);border-radius:6px;padding:6px 10px;font-size:11px;font-weight:700;cursor:pointer;">CROUCH/SLIDE</button>',
                '<button type="button" data-action="proneToggle" style="background:rgba(15,23,42,0.82);color:#f8fafc;border:1px solid rgba(148,163,184,0.35);border-radius:6px;padding:6px 10px;font-size:11px;font-weight:700;cursor:pointer;">PRONE</button>',
                '<button type="button" data-action="dive" style="background:rgba(15,23,42,0.82);color:#f8fafc;border:1px solid rgba(148,163,184,0.35);border-radius:6px;padding:6px 10px;font-size:11px;font-weight:700;cursor:pointer;">DIVE</button>',
                '<button type="button" data-hud="edit-ui-btn" style="background:rgba(37,99,235,0.82);color:#ffffff;border:1px solid rgba(147,197,253,0.5);border-radius:6px;padding:6px 10px;font-size:11px;font-weight:700;cursor:pointer;">EDIT UI</button>',
                '</div>',

                // 自定義 UI 精簡調整面板
                '<div data-hud="custom-ui-panel" style="position:fixed;top:116px;right:18px;width:220px;background:rgba(15,23,42,0.92);border:1px solid rgba(148,163,184,0.35);border-radius:8px;padding:10px 12px;display:none;pointer-events:auto;font-size:11px;">',
                '<div style="font-weight:700;margin-bottom:6px;color:#38bdf8;">CUSTOM UI LAYOUT</div>',
                '<div style="color:#cbd5e1;margin-bottom:8px;">拖曳 HUD 區塊調整位置，或重設為預設配置。</div>',
                '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">',
                '<span>HUD SCALE</span>',
                '<input type="range" data-hud="hud-scale-input" min="0.7" max="1.35" step="0.05" value="1" style="width:105px;" />',
                '</div>',
                '<div style="display:flex;gap:6px;">',
                '<button type="button" data-hud="reset-ui-btn" style="flex:1;background:rgba(239,68,68,0.8);color:#fff;border:none;border-radius:5px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer;">RESET</button>',
                '<button type="button" data-hud="done-ui-btn" style="flex:1;background:rgba(34,197,94,0.8);color:#fff;border:none;border-radius:5px;padding:5px 8px;font-size:11px;font-weight:700;cursor:pointer;">DONE</button>',
                '</div>',
                '</div>',

                // 右下：武器名稱與彈匣／備彈
                '<div data-hud="weapon-box" data-custom-ui="hud_weapon" style="position:fixed;bottom:18px;right:18px;text-align:right;background:rgba(10,16,24,0.72);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:10px 16px;pointer-events:auto;">',
                '<div data-hud="weapon-name" style="font-size:12px;letter-spacing:0.08em;color:#fbbf24;font-weight:700;">M4A1 URGI</div>',
                '<div style="font-size:24px;font-weight:800;line-height:1.15;margin-top:2px;"><span data-hud="ammo-mag">30</span><span style="font-size:14px;color:#94a3b8;font-weight:600;"> / <span data-hud="ammo-reserve">150</span></span></div>',
                '<div data-hud="reload-hint" style="font-size:11px;color:#f87171;height:14px;margin-top:2px;"></div>',
                '</div>'
            ].join('');

            this._container.appendChild(root);
            this._rootEl = root;

            this._els = {
                damageVignette: root.querySelector('[data-hud="damage-vignette"]'),
                radarBox: root.querySelector('[data-hud="radar-box"]'),
                radarCanvas: root.querySelector('[data-hud="radar-canvas"]'),
                waveBox: root.querySelector('[data-hud="wave-box"]'),
                waveNum: root.querySelector('[data-hud="wave-num"]'),
                scoreNum: root.querySelector('[data-hud="score-num"]'),
                enemyCount: root.querySelector('[data-hud="enemy-count"]'),
                stanceVal: root.querySelector('[data-hud="stance-val"]'),
                crosshairWrap: root.querySelector('[data-hud="crosshair-wrap"]'),
                chTop: root.querySelector('[data-hud="ch-top"]'),
                chBottom: root.querySelector('[data-hud="ch-bottom"]'),
                chLeft: root.querySelector('[data-hud="ch-left"]'),
                chRight: root.querySelector('[data-hud="ch-right"]'),
                chCenter: root.querySelector('[data-hud="ch-center"]'),
                hitmarker: root.querySelector('[data-hud="hitmarker"]'),
                vitalsBox: root.querySelector('[data-hud="vitals-box"]'),
                armorVal: root.querySelector('[data-hud="armor-val"]'),
                armorBar: root.querySelector('[data-hud="armor-bar"]'),
                hpVal: root.querySelector('[data-hud="hp-val"]'),
                hpBar: root.querySelector('[data-hud="hp-bar"]'),
                stanceBar: root.querySelector('[data-hud="stance-bar"]'),
                editUiBtn: root.querySelector('[data-hud="edit-ui-btn"]'),
                customUiPanel: root.querySelector('[data-hud="custom-ui-panel"]'),
                hudScaleInput: root.querySelector('[data-hud="hud-scale-input"]'),
                resetUiBtn: root.querySelector('[data-hud="reset-ui-btn"]'),
                doneUiBtn: root.querySelector('[data-hud="done-ui-btn"]'),
                weaponBox: root.querySelector('[data-hud="weapon-box"]'),
                weaponName: root.querySelector('[data-hud="weapon-name"]'),
                ammoMag: root.querySelector('[data-hud="ammo-mag"]'),
                ammoReserve: root.querySelector('[data-hud="ammo-reserve"]'),
                reloadHint: root.querySelector('[data-hud="reload-hint"]')
            };
        }

        _bindHudControls() {
            const e = this._els;
            const customizer = TacticalWarfare.UiHudCustomizer;

            if (e.stanceBar) {
                const actionBtns = e.stanceBar.querySelectorAll('[data-action]');
                for (let i = 0; i < actionBtns.length; i = i + 1) {
                    const btn = actionBtns[i];
                    const act = btn.getAttribute('data-action');
                    btn.addEventListener('pointerdown', (ev) => {
                        ev.stopPropagation();
                        if (customizer && typeof customizer.editMode === 'boolean' && customizer.editMode) {
                            return;
                        }
                        if (customizer && typeof customizer.triggerAction === 'function') {
                            customizer.triggerAction(act);
                        }
                    });
                }
            }

            const setEditPanelOpen = (open) => {
                if (customizer && typeof customizer.setEditMode === 'function') {
                    customizer.setEditMode(open);
                }
                if (e.customUiPanel) {
                    e.customUiPanel.style.display = open ? 'block' : 'none';
                }
            };

            if (e.editUiBtn) {
                e.editUiBtn.addEventListener('pointerdown', (ev) => {
                    ev.stopPropagation();
                    const isOpen = e.customUiPanel && e.customUiPanel.style.display === 'block';
                    setEditPanelOpen(!isOpen);
                });
            }

            if (e.doneUiBtn) {
                e.doneUiBtn.addEventListener('pointerdown', (ev) => {
                    ev.stopPropagation();
                    setEditPanelOpen(false);
                });
            }

            if (e.resetUiBtn) {
                e.resetUiBtn.addEventListener('pointerdown', (ev) => {
                    ev.stopPropagation();
                    if (customizer && typeof customizer.resetToDefault === 'function') {
                        customizer.resetToDefault(true);
                    }
                    if (e.hudScaleInput) {
                        e.hudScaleInput.value = '1';
                    }
                });
            }

            if (e.hudScaleInput) {
                e.hudScaleInput.addEventListener('input', () => {
                    const sc = parseFloat(e.hudScaleInput.value) || 1.0;
                    if (customizer && typeof customizer.applyPatch === 'function') {
                        customizer.applyPatch({ panels: { hudScale: sc } }, true);
                    }
                });
            }
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

            if (Events.GAME_START) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_START, () => {
                        this.setVisible(true);
                    })
                );
            }

            if (Events.GAME_OVER || Events.GAME_RESET) {
                const hideEvt = Events.GAME_OVER || Events.GAME_RESET;
                this._unsubscribers.push(
                    EventBus.on(hideEvt, () => {
                        const phase = GameState && typeof GameState.get === 'function'
                            ? GameState.get('phase', 'lobby')
                            : 'lobby';
                        this.setVisible(phase === 'combat' || phase === 'playing');
                    })
                );
            }

            if (Events.ENEMY_HIT) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_HIT, (payload) => {
                        this._hitMarkerTimer = 0.14;
                        this._hitMarkerHeadshot = Boolean(payload && payload.isHeadshot);
                    })
                );
            }

            if (Events.PLAYER_DAMAGE) {
                this._unsubscribers.push(
                    EventBus.on(Events.PLAYER_DAMAGE, () => {
                        this._damageFlashTimer = 0.28;
                    })
                );
            }
        }

        setVisible(vis) {
            this.visible = Boolean(vis);
            if (this._rootEl) {
                this._rootEl.style.display = this.visible ? 'block' : 'none';
            }
            if (!this.visible && this._els.customUiPanel) {
                this._els.customUiPanel.style.display = 'none';
                if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.setEditMode === 'function') {
                    TacticalWarfare.UiHudCustomizer.setEditMode(false);
                }
            }
        }

        isVisible() {
            return this.visible;
        }

        _getHudCustomConfig() {
            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.getConfig === 'function') {
                return TacticalWarfare.UiHudCustomizer.getConfig();
            }
            return {
                crosshair: { enabled: true, color: '#38ef7d', size: 10, thickness: 2, gap: 6, opacity: 0.92, dynamicSpread: true },
                radar: { enabled: true, scale: 1.0, range: 42, opacity: 0.85, rotateWithPlayer: true },
                panels: { healthArmorVisible: true, ammoWeaponVisible: true, waveScoreVisible: true, hudScale: 1.0, hudOpacity: 0.92 }
            };
        }

        _syncFromState() {
            const e = this._els;
            if (!e || !e.hpVal) return;

            const raw = GameState && GameState.raw ? GameState.raw : {};
            const p = raw.player || {};
            const w = raw.weapons || {};
            const wave = raw.wave || {};

            const hp = clamp(Number(p.hp ?? 100), 0, 100);
            const armor = clamp(Number(p.armor ?? 100), 0, 100);

            e.hpVal.textContent = String(Math.round(hp));
            e.hpBar.style.width = hp + '%';
            e.armorVal.textContent = String(Math.round(armor));
            e.armorBar.style.width = armor + '%';

            if (e.stanceVal) {
                let stance = 'STAND';
                if (p.isDiving) stance = 'DIVE';
                else if (p.isProne) stance = 'PRONE';
                else if (p.isSliding) stance = 'SLIDE';
                else if (p.isCrouching) stance = 'CROUCH';
                else if (p.isSprinting) stance = 'SPRINT';
                e.stanceVal.textContent = stance;
            }

            const activeId = w.activeId || 'M4A1';
            const spec = TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil.getWeaponSpec === 'function'
                ? TacticalWarfare.BallisticsRecoil.getWeaponSpec(activeId)
                : null;
            e.weaponName.textContent = spec && spec.name ? spec.name : activeId;
            e.ammoMag.textContent = String(Math.max(0, Number(w.mag ?? 30)));
            e.ammoReserve.textContent = String(Math.max(0, Number(w.reserveAmmo ?? 150)));

            if (w.isReloading) {
                const pct = Math.round(clamp(Number(w.reloadProgress || 0) * 100, 0, 100));
                e.reloadHint.textContent = 'RELOADING ' + pct + '%';
            } else if (Number(w.mag ?? 30) <= 0) {
                e.reloadHint.textContent = 'NO MAG - PRESS R';
            } else {
                e.reloadHint.textContent = '';
            }

            e.waveNum.textContent = String(Number(wave.currentWave ?? 1));
            e.scoreNum.textContent = String(Number(wave.score ?? 0));

            const aliveEnemies = TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.getAliveCount === 'function'
                ? TacticalWarfare.EnemyTacticalAI.getAliveCount()
                : Number(wave.enemiesRemaining ?? 0);
            e.enemyCount.textContent = String(aliveEnemies);
        }

        _updateCrosshair(hudCfg, spreadVal, isAiming) {
            const e = this._els;
            const ch = hudCfg.crosshair || {};
            if (!e.crosshairWrap) return;

            if (!ch.enabled || isAiming) {
                e.chTop.style.display = 'none';
                e.chBottom.style.display = 'none';
                e.chLeft.style.display = 'none';
                e.chRight.style.display = 'none';
                e.chCenter.style.display = 'none';
                return;
            }

            e.chTop.style.display = 'block';
            e.chBottom.style.display = 'block';
            e.chLeft.style.display = 'block';
            e.chRight.style.display = 'block';
            e.chCenter.style.display = 'block';

            const dynBonus = ch.dynamicSpread ? clamp((Number(spreadVal) || 0) * 260, 0, 22) : 0;
            const gap = (Number(ch.gap) || 6) + dynBonus;
            const len = Number(ch.size) || 10;
            const thick = Number(ch.thickness) || 2;
            const col = ch.color || '#38ef7d';
            const op = String(ch.opacity ?? 0.92);

            e.crosshairWrap.style.opacity = op;
            e.chCenter.style.background = col;

            e.chTop.style.width = thick + 'px';
            e.chTop.style.height = len + 'px';
            e.chTop.style.background = col;
            e.chTop.style.marginTop = (-gap) + 'px';

            e.chBottom.style.width = thick + 'px';
            e.chBottom.style.height = len + 'px';
            e.chBottom.style.background = col;
            e.chBottom.style.marginTop = gap + 'px';

            e.chLeft.style.width = len + 'px';
            e.chLeft.style.height = thick + 'px';
            e.chLeft.style.background = col;
            e.chLeft.style.marginLeft = (-gap) + 'px';

            e.chRight.style.width = len + 'px';
            e.chRight.style.height = thick + 'px';
            e.chRight.style.background = col;
            e.chRight.style.marginLeft = gap + 'px';
        }

        _renderRadar(hudCfg) {
            const e = this._els;
            const radar = hudCfg.radar || {};
            if (!e.radarBox || !e.radarCanvas) return;

            if (!radar.enabled) {
                e.radarBox.style.display = 'none';
                return;
            }

            e.radarBox.style.display = 'block';
            e.radarBox.style.opacity = String(radar.opacity ?? 0.85);

            const ctx = e.radarCanvas.getContext('2d');
            if (!ctx) return;

            const w = e.radarCanvas.width;
            const h = e.radarCanvas.height;
            const cx = w * 0.5;
            const cy = h * 0.5;
            const maxRadiusPx = w * 0.44;
            const worldRange = Math.max(10, Number(radar.range) || 42);

            ctx.clearRect(0, 0, w, h);

            ctx.strokeStyle = 'rgba(56, 239, 125, 0.22)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(cx, cy, maxRadiusPx * 0.5, 0, Math.PI * 2);
            ctx.moveTo(cx - maxRadiusPx, cy);
            ctx.lineTo(cx + maxRadiusPx, cy);
            ctx.moveTo(cx, cy - maxRadiusPx);
            ctx.lineTo(cx, cy + maxRadiusPx);
            ctx.stroke();

            const raw = GameState && GameState.raw ? GameState.raw : {};
            const p = raw.player || {};
            const px = Number(p.position && p.position.x) || 0;
            const pz = Number(p.position && p.position.z) || 0;
            const yaw = Number(p.yaw) || 0;
            const rotCos = radar.rotateWithPlayer ? Math.cos(-yaw) : 1;
            const rotSin = radar.rotateWithPlayer ? Math.sin(-yaw) : 0;

            if (TacticalWarfare.EnemySoldierMesh && typeof TacticalWarfare.EnemySoldierMesh.getAllSoldiers === 'function') {
                const soldiers = TacticalWarfare.EnemySoldierMesh.getAllSoldiers();
                ctx.fillStyle = '#ef4444';
                for (let i = 0; i < soldiers.length; i = i + 1) {
                    const s = soldiers[i];
                    if (!s || !s.alive || !s.position) continue;
                    const dx = s.position.x - px;
                    const dz = s.position.z - pz;
                    const rx = dx * rotCos - dz * rotSin;
                    const rz = dx * rotSin + dz * rotCos;
                    const sx = clamp((rx / worldRange) * maxRadiusPx, -maxRadiusPx, maxRadiusPx);
                    const sy = clamp((rz / worldRange) * maxRadiusPx, -maxRadiusPx, maxRadiusPx);

                    ctx.beginPath();
                    ctx.arc(cx + sx, cy + sy, 3.2, 0, Math.PI * 2);
                    ctx.fill();
                }
            }

            ctx.save();
            ctx.translate(cx, cy);
            if (!radar.rotateWithPlayer) {
                ctx.rotate(-yaw);
            }
            ctx.fillStyle = '#38ef7d';
            ctx.beginPath();
            ctx.moveTo(0, -6);
            ctx.lineTo(4.5, 5);
            ctx.lineTo(0, 2.5);
            ctx.lineTo(-4.5, 5);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }

        update(deltaTime) {
            if (!this.visible || !this._rootEl) {
                return;
            }

            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const hudCfg = this._getHudCustomConfig();
            const panels = hudCfg.panels || {};

            if (this._els.vitalsBox) {
                this._els.vitalsBox.style.display = panels.healthArmorVisible === false ? 'none' : 'block';
                this._els.vitalsBox.style.opacity = String(panels.hudOpacity ?? 0.92);
            }
            if (this._els.weaponBox) {
                this._els.weaponBox.style.display = panels.ammoWeaponVisible === false ? 'none' : 'block';
                this._els.weaponBox.style.opacity = String(panels.hudOpacity ?? 0.92);
            }
            if (this._els.waveBox) {
                this._els.waveBox.style.display = panels.waveScoreVisible === false ? 'none' : 'block';
                this._els.waveBox.style.opacity = String(panels.hudOpacity ?? 0.92);
            }

            this._syncFromState();

            const raw = GameState && GameState.raw ? GameState.raw : {};
            const w = raw.weapons || {};
            this._updateCrosshair(hudCfg, w.spread || 0, Boolean(w.isAiming));

            if (this._els.hitmarker) {
                if (this._hitMarkerTimer > 0) {
                    this._hitMarkerTimer = Math.max(0, this._hitMarkerTimer - dt);
                    this._els.hitmarker.style.opacity = '1';
                    this._els.hitmarker.style.borderColor = this._hitMarkerHeadshot ? '#fbbf24' : '#ffffff';
                } else {
                    this._els.hitmarker.style.opacity = '0';
                }
            }

            if (this._els.damageVignette) {
                if (this._damageFlashTimer > 0) {
                    this._damageFlashTimer = Math.max(0, this._damageFlashTimer - dt);
                    this._els.damageVignette.style.opacity = String(clamp(this._damageFlashTimer / 0.28, 0, 1));
                } else {
                    this._els.damageVignette.style.opacity = '0';
                }
            }

            this._renderRadar(hudCfg);
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];

            if (this._rootEl && this._rootEl.parentNode) {
                this._rootEl.parentNode.removeChild(this._rootEl);
            }
            this._rootEl = null;
            this._els = {};
            this.visible = false;
            this.initialized = false;
        }
    }

    const uiCombatHudInstance = new UiCombatHud();

    const moduleExport = {
        UiCombatHudClass: UiCombatHud,
        instance: uiCombatHudInstance
    };

    TacticalWarfare.UiCombatHud = uiCombatHudInstance;
    TacticalWarfare.registerModule('34_ui_combat_hud', moduleExport);
})(window);
