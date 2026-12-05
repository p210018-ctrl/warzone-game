(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('37_main_bootstrap.js must load after 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    // 與 27_enemy_upper_lower_ik.js UPPER_LOWER_IK_CONFIG 及 30_enemy_tactical_ai.js AI_CONFIG 對齊（執行期亦會動態讀取 config）
    const DEFAULT_CRAB_MIN_LATERAL_SPEED = 0.16;
    const DEFAULT_CRAB_EXPLICIT_STRAFE_MIN_LATERAL_SPEED = 0.14;
    const DEFAULT_CRAB_LATERAL_TO_FORWARD_RATIO = 0.35;
    const DEFAULT_WALK_TO_RUN_START_SPEED = 2.25;
    const DEFAULT_WALK_TO_RUN_END_SPEED = 3.15;

    const WEAPON_MODULES = Object.freeze([
        { id: 'M4A1', keys: ['WeaponM4Urgi', 'WeaponM4A1', 'M4A1'] },
        { id: 'MP5', keys: ['WeaponSmgMp5', 'WeaponMp5', 'MP5'] },
        { id: 'AX50', keys: ['WeaponSniperAx50', 'WeaponAx50', 'AX50'] },
        { id: 'X16', keys: ['WeaponPistolX16', 'WeaponX16', 'X16'] }
    ]);

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function spearCycleWave(phase) {
        const s = Math.sin(phase);
        const sign = s >= 0 ? 1 : -1;
        return sign * Math.pow(Math.abs(s), 0.78) * 0.5 + 0.5;
    }

    function resolveIkConfig() {
        const ikMod = TacticalWarfare.EnemyUpperLowerIK;
        if (ikMod && (ikMod.UPPER_LOWER_IK_CONFIG || ikMod.IK_CONFIG)) {
            return ikMod.UPPER_LOWER_IK_CONFIG || ikMod.IK_CONFIG;
        }
        const regMod = (typeof TacticalWarfare.getModule === 'function'
            ? TacticalWarfare.getModule('27_enemy_upper_lower_ik')
            : (TacticalWarfare.modules && TacticalWarfare.modules['27_enemy_upper_lower_ik'])) || null;
        if (regMod && (regMod.UPPER_LOWER_IK_CONFIG || regMod.IK_CONFIG)) {
            return regMod.UPPER_LOWER_IK_CONFIG || regMod.IK_CONFIG;
        }
        return null;
    }

    function resolveAiConfig() {
        const aiMod = TacticalWarfare.EnemyTacticalAI;
        if (aiMod && aiMod.AI_CONFIG) {
            return aiMod.AI_CONFIG;
        }
        const regMod = (typeof TacticalWarfare.getModule === 'function'
            ? TacticalWarfare.getModule('30_enemy_tactical_ai')
            : (TacticalWarfare.modules && TacticalWarfare.modules['30_enemy_tactical_ai'])) || null;
        if (regMod && regMod.AI_CONFIG) {
            return regMod.AI_CONFIG;
        }
        return null;
    }

    function classifyCrabFromSpeeds(isMoving, forwardSpeed, rightSpeed, forcedStrafing) {
        if (!isMoving) return false;
        const ikCfg = resolveIkConfig();
        const minLateral = (ikCfg && typeof ikCfg.crabMinLateralSpeed === 'number')
            ? ikCfg.crabMinLateralSpeed
            : DEFAULT_CRAB_MIN_LATERAL_SPEED;
        const explicitMinLateral = DEFAULT_CRAB_EXPLICIT_STRAFE_MIN_LATERAL_SPEED;
        const lateralRatio = (ikCfg && typeof ikCfg.crabLateralToForwardRatio === 'number')
            ? ikCfg.crabLateralToForwardRatio
            : DEFAULT_CRAB_LATERAL_TO_FORWARD_RATIO;

        const absRight = Math.abs(rightSpeed);
        const absForward = Math.abs(forwardSpeed);
        const explicitStrafe = Boolean(forcedStrafing) && absRight >= explicitMinLateral;
        const hasEnoughLateral = absRight >= minLateral;
        const lateralRatioOk = absForward < 1e-4
            ? hasEnoughLateral
            : absRight >= absForward * lateralRatio;
        return explicitStrafe || (hasEnoughLateral && lateralRatioOk);
    }

    function resolveEnemyFallbackMoveSpeed(isCrouching, explicitRun, explicitWalk) {
        const aiCfg = resolveAiConfig();
        const aiLoc = aiCfg && aiCfg.locomotion ? aiCfg.locomotion : null;
        if (isCrouching) {
            return (aiLoc && typeof aiLoc.crouchMoveSpeed === 'number') ? aiLoc.crouchMoveSpeed : 1.32;
        }
        const ikCfg = resolveIkConfig();
        const walkStart = (ikCfg && typeof ikCfg.walkToRunStartSpeed === 'number')
            ? ikCfg.walkToRunStartSpeed
            : DEFAULT_WALK_TO_RUN_START_SPEED;
        const runEnd = (ikCfg && typeof ikCfg.walkToRunEndSpeed === 'number')
            ? ikCfg.walkToRunEndSpeed
            : DEFAULT_WALK_TO_RUN_END_SPEED;
        if (explicitRun && !explicitWalk) {
            return (aiLoc && typeof aiLoc.combatSprintSpeed === 'number') ? aiLoc.combatSprintSpeed : (runEnd + 0.50);
        }
        if (explicitWalk && !explicitRun) {
            return (aiLoc && typeof aiLoc.patrolWalkSpeed === 'number') ? aiLoc.patrolWalkSpeed : Math.max(1.45, walkStart - 0.70);
        }
        return (aiLoc && typeof aiLoc.tacticalAdvanceSpeed === 'number') ? aiLoc.tacticalAdvanceSpeed : Math.max(1.65, walkStart - 0.27);
    }

    function syncCompactEnemyGaitAfterStep(soldiers, baselineMap) {
        if (!Array.isArray(soldiers)) return;
        const activeIds = new Set();

        for (let i = 0; i < soldiers.length; i = i + 1) {
            const s = soldiers[i];
            if (!s || s.alive === false) continue;
            if (s.id) activeIds.add(s.id);

            const lPivot = s.leftLegPivot || null;
            const rPivot = s.rightLegPivot || null;
            const lThigh = s.leftThighGroup || s.leftLegPivot || null;
            const rThigh = s.rightThighGroup || s.rightLegPivot || null;
            const lShin = s.leftShinGroup || s.leftKneePivot || null;
            const rShin = s.rightShinGroup || s.rightKneePivot || null;

            // 與 27_enemy_upper_lower_ik.js 關節夾限完全對齊（走路／跑步分離步態＋Gather-First 純橫向戰術併步）
            if (lPivot && lPivot.rotation) {
                lPivot.rotation.z = clamp(lPivot.rotation.z, -0.78, 0.78);
            }
            if (rPivot && rPivot.rotation) {
                rPivot.rotation.z = clamp(rPivot.rotation.z, -0.78, 0.78);
            }
            if (lThigh && lThigh.rotation) {
                lThigh.rotation.x = clamp(lThigh.rotation.x, -0.55, 1.85);
                lThigh.rotation.y = clamp(lThigh.rotation.y, -0.58, 0.58);
            }
            if (rThigh && rThigh.rotation) {
                rThigh.rotation.x = clamp(rThigh.rotation.x, -0.55, 1.85);
                rThigh.rotation.y = clamp(rThigh.rotation.y, -0.58, 0.58);
            }
            if (lShin && lShin.rotation) {
                lShin.rotation.x = clamp(lShin.rotation.x, -2.20, 0.08);
            }
            if (rShin && rShin.rotation) {
                rShin.rotation.x = clamp(rShin.rotation.x, -2.20, 0.08);
            }
            if (s.rootGroup && typeof s.rootGroup.updateMatrixWorld === 'function') {
                s.rootGroup.updateMatrixWorld(true);
            }
        }

        if (baselineMap && typeof baselineMap.forEach === 'function') {
            baselineMap.forEach((_, key) => {
                if (!activeIds.has(key)) {
                    baselineMap.delete(key);
                }
            });
        }
    }

    function resolveNamespaceModule(keys) {
        if (!TacticalWarfare || !Array.isArray(keys)) return null;
        for (let i = 0; i < keys.length; i = i + 1) {
            const k = keys[i];
            if (k && TacticalWarfare[k]) {
                return { key: k, mod: TacticalWarfare[k] };
            }
        }
        return null;
    }

    function isSniperScopeActive(opticsMod, weaponId, isAiming) {
        if (!isAiming || weaponId !== 'AX50' || !opticsMod) return false;
        if (typeof opticsMod._isSniperScopeEquipped === 'function') {
            return Boolean(opticsMod._isSniperScopeEquipped());
        }
        const opticId = String(opticsMod.opticId || '').toLowerCase();
        return opticId.indexOf('sniper') !== -1
            || opticId.indexOf('scope') !== -1
            || opticId.indexOf('8x') !== -1
            || opticId.indexOf('6x') !== -1
            || opticId.indexOf('5-25') !== -1;
    }

    function clearSoldierManager(meshMgr) {
        if (!meshMgr) return;
        if (typeof meshMgr.clearAll === 'function') {
            meshMgr.clearAll();
        } else if (typeof meshMgr.clearAllSoldiers === 'function') {
            meshMgr.clearAllSoldiers();
        } else if (typeof meshMgr.clear === 'function') {
            meshMgr.clear();
        }
    }

    function clearEnemyIKStates() {
        const ikMod = TacticalWarfare.EnemyUpperLowerIK;
        if (ikMod && ikMod._states && typeof ikMod._states.clear === 'function') {
            ikMod._states.clear();
        }
    }

    class MainBootstrap {
        constructor() {
            this.initialized = false;
            this.running = false;
            this.paused = false;

            this._rafId = null;
            this._lastTimeMs = 0;
            this._unsubscribers = [];

            this._activeWeaponId = 'M4A1';
            this._lastOpticId = null;
            this._lastLaserId = null;
            this._isAiming = false;
            this._baseFov = null;
            this._grenadeCooldown = 0;
            this._activeGrenades = [];
            this._grenadeGroup = null;
            this._spearPhase = 0;
            this._smoothSpeedRatio = 0;
            this._lastPrimaryAmmo = null;
            this._legBaselineBySoldier = new Map();
        }

        _setLobby3dActive(active, syncWeaponId) {
            const lobby3d = TacticalWarfare.UiLobby3d;
            if (!lobby3d) return;

            const isActive = Boolean(active);
            if (typeof lobby3d.setActive === 'function') {
                lobby3d.setActive(isActive);
            }
            if (typeof lobby3d.setVisible === 'function') {
                lobby3d.setVisible(isActive);
            }
            if (lobby3d.rootGroup) {
                lobby3d.rootGroup.visible = isActive;
            }
            if (lobby3d.group) {
                lobby3d.group.visible = isActive;
            }
            if (lobby3d.showcaseGroup) {
                lobby3d.showcaseGroup.visible = isActive;
            }
            if (lobby3d.pedestalGroup) {
                lobby3d.pedestalGroup.visible = isActive;
            }

            if (isActive && syncWeaponId && typeof lobby3d.setShowcaseWeapon === 'function') {
                lobby3d.setShowcaseWeapon(syncWeaponId);
                this._syncLobbyShowcaseAttachments(true);
            }
        }

        _isFiringRangeMode() {
            if (!GameState || typeof GameState.get !== 'function') return false;
            const matchFlag = Boolean(GameState.get('match.isFiringRange', false));
            const mapId = GameState.get('world.mapId', '');
            return matchFlag || mapId === 'firing_range';
        }

        _keepRangePlayerSafe() {
            if (!this._isFiringRangeMode() || !GameState) return;
            if (typeof GameState.patch === 'function') {
                GameState.patch('player', {
                    hp: 100,
                    maxHp: 100,
                    armor: 100,
                    maxArmor: 100,
                    isDead: false,
                    alive: true
                }, true);
            }
        }

        _checkWarzoneQuickSwitchToX16() {
            if (this._isFiringRangeMode()) return;
            const phase = this._getCurrentPhase();
            if (phase !== 'combat') return;

            const br = TacticalWarfare.BallisticsRecoil;
            const currentId = (br && br.activeWeaponId) || this._activeWeaponId || 'M4A1';
            if (currentId === 'X16') return;

            let curAmmo = null;
            if (br && br.ammoByWeapon && typeof br.ammoByWeapon[currentId] === 'number') {
                curAmmo = br.ammoByWeapon[currentId];
            } else if (GameState && typeof GameState.get === 'function') {
                const stAmmo = GameState.get('weapons.ammo', null);
                if (typeof stAmmo === 'number') curAmmo = stAmmo;
            }

            if (typeof curAmmo === 'number') {
                if (curAmmo > 0) {
                    this._lastPrimaryAmmo = curAmmo;
                } else if (curAmmo === 0 && this._lastPrimaryAmmo !== 0) {
                    this._lastPrimaryAmmo = 0;
                    if (br && typeof br.equipWeapon === 'function') {
                        br.equipWeapon('X16');
                    } else if (GameState && typeof GameState.patch === 'function') {
                        GameState.patch('weapon', { currentId: 'X16' }, true);
                        GameState.patch('weapons', { activeId: 'X16' }, true);
                    }
                    this._applyActiveWeaponVisibility('X16', { fastDraw: true });
                    if (TacticalWarfare.UiKillfeedScore && typeof TacticalWarfare.UiKillfeedScore.showBanner === 'function') {
                        TacticalWarfare.UiKillfeedScore.showBanner('PRIMARY DRY — FAST DRAW X16', 1.8);
                    }
                }
            }
        }

        _resolveSceneAndCamera() {
            const rendererCore = TacticalWarfare.RendererCore || {};
            const scene = rendererCore.scene
                || (typeof rendererCore.getScene === 'function' ? rendererCore.getScene() : null)
                || TacticalWarfare.scene
                || null;
            const camera = rendererCore.camera
                || (typeof rendererCore.getCamera === 'function' ? rendererCore.getCamera() : null)
                || TacticalWarfare.camera
                || null;
            const weaponCamera = rendererCore.weaponCamera
                || (typeof rendererCore.getWeaponCamera === 'function' ? rendererCore.getWeaponCamera() : null)
                || camera;
            return { scene, camera, weaponCamera };
        }

        _getInputController() {
            return TacticalWarfare.InputController
                || TacticalWarfare.InputManager
                || TacticalWarfare.Controls
                || null;
        }

        _getCurrentPhase() {
            if (!GameState) return 'lobby';
            if (typeof GameState.get === 'function') {
                const p = GameState.get('phase', null) || GameState.get('game.phase', null);
                if (typeof p === 'string' && p.length > 0) return p.toLowerCase();
            }
            if (GameState.state && typeof GameState.state.phase === 'string') {
                return GameState.state.phase.toLowerCase();
            }
            return 'lobby';
        }

        _setGamePhase(phase) {
            const nextPhase = String(phase || 'lobby').toLowerCase();
            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('', { phase: nextPhase }, true);
                GameState.patch('game', { phase: nextPhase }, true);
            } else if (GameState && GameState.state) {
                GameState.state.phase = nextPhase;
            }
            if (EventBus && Events.STATE_CHANGED) {
                EventBus.emit(Events.STATE_CHANGED, { path: 'phase', value: nextPhase });
            }
        }

        _getSelectedWeaponId(fallbackId) {
            if (GameState && typeof GameState.get === 'function') {
                const w = GameState.get('weapon.currentId', null)
                    || GameState.get('weapons.activeId', null)
                    || GameState.get('loadout.primary', null);
                if (typeof w === 'string' && w.length > 0) {
                    return w;
                }
            }
            return fallbackId || 'M4A1';
        }

        _getWeaponEntries() {
            const list = [];
            for (let i = 0; i < WEAPON_MODULES.length; i = i + 1) {
                const item = WEAPON_MODULES[i];
                const resolved = resolveNamespaceModule(item.keys);
                if (resolved && resolved.mod) {
                    list.push({ id: item.id, key: resolved.key, mod: resolved.mod });
                }
            }
            return list;
        }

        _resolveEntityPos(ent) {
            if (!ent) return null;
            const p = ent.position || (ent.mesh && ent.mesh.position) || (ent.rootGroup && ent.rootGroup.position) || null;
            if (!p || typeof p.x !== 'number' || typeof p.z !== 'number') return null;
            return p;
        }

        _resolveEntityVel(ent) {
            if (!ent) return null;
            if (ent.velocity && typeof ent.velocity.x === 'number') return ent.velocity;
            if (ent.vel && typeof ent.vel.x === 'number') return ent.vel;
            return null;
        }

        _syncEntityTransform(ent, pos) {
            if (!ent || !pos) return;
            if (ent.position && ent.position !== pos) {
                ent.position.x = pos.x;
                if (typeof pos.y === 'number') ent.position.y = pos.y;
                ent.position.z = pos.z;
            }
            if (ent.mesh && ent.mesh.position && ent.mesh.position !== pos) {
                ent.mesh.position.x = pos.x;
                if (typeof pos.y === 'number') ent.mesh.position.y = pos.y;
                ent.mesh.position.z = pos.z;
            }
            if (ent.rootGroup && ent.rootGroup.position && ent.rootGroup.position !== pos) {
                ent.rootGroup.position.x = pos.x;
                if (typeof pos.y === 'number') ent.rootGroup.position.y = pos.y;
                ent.rootGroup.position.z = pos.z;
            }
        }

        _collectStaticCollisionBoxes() {
            const boxes = [];
            const sources = [
                TacticalWarfare.MapBuildings,
                TacticalWarfare.MapPropsCovers,
                TacticalWarfare.PhysicsCollision
            ];
            for (let sIdx = 0; sIdx < sources.length; sIdx = sIdx + 1) {
                const src = sources[sIdx];
                if (!src) continue;
                const arrays = [];
                if (typeof src.getColliders === 'function') arrays.push(src.getColliders());
                if (typeof src.getCollisionBoxes === 'function') arrays.push(src.getCollisionBoxes());
                if (typeof src.getBoxes === 'function') arrays.push(src.getBoxes());
                if (Array.isArray(src.colliders)) arrays.push(src.colliders);
                if (Array.isArray(src.collisionBoxes)) arrays.push(src.collisionBoxes);
                if (Array.isArray(src.boxes)) arrays.push(src.boxes);
                if (Array.isArray(src.obstacles)) arrays.push(src.obstacles);
                if (Array.isArray(src.covers)) arrays.push(src.covers);
                if (Array.isArray(src.buildings)) arrays.push(src.buildings);

                for (let aIdx = 0; aIdx < arrays.length; aIdx = aIdx + 1) {
                    const arr = arrays[aIdx];
                    if (!Array.isArray(arr)) continue;
                    for (let i = 0; i < arr.length; i = i + 1) {
                        const item = arr[i];
                        if (!item) continue;
                        const b = item.box || item.bounds || item.aabb || item;
                        if (typeof b.minX === 'number' && typeof b.maxX === 'number' &&
                            typeof b.minZ === 'number' && typeof b.maxZ === 'number') {
                            boxes.push({
                                minX: b.minX,
                                maxX: b.maxX,
                                minY: typeof b.minY === 'number' ? b.minY : -5,
                                maxY: typeof b.maxY === 'number' ? b.maxY : 12,
                                minZ: b.minZ,
                                maxZ: b.maxZ
                            });
                        } else if (b.min && b.max &&
                            typeof b.min.x === 'number' && typeof b.max.x === 'number' &&
                            typeof b.min.z === 'number' && typeof b.max.z === 'number') {
                            boxes.push({
                                minX: b.min.x,
                                maxX: b.max.x,
                                minY: typeof b.min.y === 'number' ? b.min.y : -5,
                                maxY: typeof b.max.y === 'number' ? b.max.y : 12,
                                minZ: b.min.z,
                                maxZ: b.max.z
                            });
                        }
                    }
                }
            }
            return boxes;
        }

        _pushCircleOutOfBoxes(pos, radius, boxes) {
            if (!pos || !Array.isArray(boxes) || boxes.length === 0) return false;
            const footY = typeof pos.y === 'number' ? pos.y : 0;
            const headY = footY + 1.75;
            let moved = false;

            for (let i = 0; i < boxes.length; i = i + 1) {
                const b = boxes[i];
                if (headY <= b.minY + 0.05 || footY >= b.maxY - 0.05) continue;

                const closestX = clamp(pos.x, b.minX, b.maxX);
                const closestZ = clamp(pos.z, b.minZ, b.maxZ);
                const dx = pos.x - closestX;
                const dz = pos.z - closestZ;
                const distSq = dx * dx + dz * dz;

                if (distSq < radius * radius) {
                    moved = true;
                    if (distSq > 1e-8) {
                        const dist = Math.sqrt(distSq);
                        const push = radius - dist;
                        pos.x += (dx / dist) * push;
                        pos.z += (dz / dist) * push;
                    } else {
                        const penLeft = Math.abs(pos.x - b.minX);
                        const penRight = Math.abs(b.maxX - pos.x);
                        const penTop = Math.abs(pos.z - b.minZ);
                        const penBottom = Math.abs(b.maxZ - pos.z);
                        const minPen = Math.min(penLeft, penRight, penTop, penBottom);
                        if (minPen === penLeft) pos.x = b.minX - radius;
                        else if (minPen === penRight) pos.x = b.maxX + radius;
                        else if (minPen === penTop) pos.z = b.minZ - radius;
                        else pos.z = b.maxZ + radius;
                    }
                }
            }
            return moved;
        }

        _collectVehicleBlockers() {
            const vehicles = [];
            const sources = [TacticalWarfare.MapBuildings, TacticalWarfare.MapPropsCovers];
            for (let sIdx = 0; sIdx < sources.length; sIdx = sIdx + 1) {
                const src = sources[sIdx];
                if (!src) continue;
                const arrays = [];
                if (Array.isArray(src.vehicles)) arrays.push(src.vehicles);
                if (Array.isArray(src.props)) arrays.push(src.props);
                if (typeof src.getVehicles === 'function') arrays.push(src.getVehicles());
                for (let aIdx = 0; aIdx < arrays.length; aIdx = aIdx + 1) {
                    const arr = arrays[aIdx];
                    if (!Array.isArray(arr)) continue;
                    for (let i = 0; i < arr.length; i = i + 1) {
                        const v = arr[i];
                        if (!v) continue;
                        const tag = String(v.type || v.kind || v.name || '').toLowerCase();
                        if (tag.indexOf('car') !== -1 || tag.indexOf('truck') !== -1 ||
                            tag.indexOf('humvee') !== -1 || tag.indexOf('van') !== -1 ||
                            tag.indexOf('vehicle') !== -1 || tag.indexOf('apc') !== -1) {
                            const vp = this._resolveEntityPos(v);
                            if (vp) {
                                vehicles.push({
                                    pos: vp,
                                    radius: typeof v.radius === 'number' ? v.radius : 1.85,
                                    minY: typeof vp.y === 'number' ? vp.y : 0,
                                    maxY: (typeof vp.y === 'number' ? vp.y : 0) + 2.0
                                });
                            }
                        }
                    }
                }
            }
            return vehicles;
        }

        _pushCircleOutOfCylinders(pos, radius, cylinders) {
            if (!pos || !Array.isArray(cylinders) || cylinders.length === 0) return false;
            const footY = typeof pos.y === 'number' ? pos.y : 0;
            let moved = false;
            for (let i = 0; i < cylinders.length; i = i + 1) {
                const c = cylinders[i];
                if (footY >= c.maxY - 0.1) continue;
                const dx = pos.x - c.pos.x;
                const dz = pos.z - c.pos.z;
                const minDist = radius + c.radius;
                const distSq = dx * dx + dz * dz;
                if (distSq < minDist * minDist) {
                    moved = true;
                    const dist = Math.sqrt(Math.max(distSq, 1e-6));
                    const push = minDist - dist;
                    pos.x += (dx / dist) * push;
                    pos.z += (dz / dist) * push;
                }
            }
            return moved;
        }

        _collectActiveCombatEntities() {
            const entities = [];
            const seen = new Set();
            const sources = [TacticalWarfare.EnemyTacticalAI, TacticalWarfare.EnemyWarzoneLocomotion];

            for (let sIdx = 0; sIdx < sources.length; sIdx = sIdx + 1) {
                const src = sources[sIdx];
                if (!src) continue;

                const pushItem = (raw) => {
                    if (!raw || typeof raw !== 'object') return;
                    const target = raw.soldier || raw.entity || raw.enemy || raw;
                    if (!target || seen.has(target)) return;
                    if (raw.alive === false || target.alive === false || raw.isDead === true || target.isDead === true) return;
                    if (typeof raw.hp === 'number' && raw.hp <= 0) return;
                    if (typeof target.hp === 'number' && target.hp <= 0) return;
                    const pos = this._resolveEntityPos(target) || this._resolveEntityPos(raw);
                    if (!pos) return;
                    seen.add(target);
                    entities.push({
                        raw: raw,
                        target: target,
                        pos: pos,
                        vel: this._resolveEntityVel(target) || this._resolveEntityVel(raw)
                    });
                };

                if (typeof src.getAllAgents === 'function') {
                    const arr = src.getAllAgents();
                    if (Array.isArray(arr)) arr.forEach(pushItem);
                }
                if (typeof src.getAllSoldiers === 'function') {
                    const arr = src.getAllSoldiers();
                    if (Array.isArray(arr)) arr.forEach(pushItem);
                }
                if (Array.isArray(src.agents)) src.agents.forEach(pushItem);
                if (Array.isArray(src.enemies)) src.enemies.forEach(pushItem);
                if (Array.isArray(src.soldiers)) src.soldiers.forEach(pushItem);
                if (src._agents && typeof src._agents.forEach === 'function') {
                    src._agents.forEach(pushItem);
                }
                if (src.agents && typeof src.agents.forEach === 'function') {
                    src.agents.forEach(pushItem);
                }
            }

            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            if (meshMgr && typeof meshMgr.getAllSoldiers === 'function') {
                const arr = meshMgr.getAllSoldiers();
                if (Array.isArray(arr)) {
                    for (let i = 0; i < arr.length; i = i + 1) {
                        const s = arr[i];
                        if (!s || seen.has(s) || s.alive === false || s.isDead === true) continue;
                        if (typeof s.hp === 'number' && s.hp <= 0) continue;
                        const pos = this._resolveEntityPos(s);
                        if (!pos) continue;
                        seen.add(s);
                        entities.push({
                            raw: s,
                            target: s,
                            pos: pos,
                            vel: this._resolveEntityVel(s)
                        });
                    }
                }
            }

            return entities;
        }

        _resolveCharacterEntityCollisions(moveRes) {
            const pm = TacticalWarfare.PlayerMovement;
            const playerPos = (pm && pm.position) || (moveRes && moveRes.position) || null;
            const playerRadius = 0.48;
            const enemyRadius = 0.44;
            const staticBoxes = this._collectStaticCollisionBoxes();
            const vehicleCyls = this._collectVehicleBlockers();
            const activeEntities = this._collectActiveCombatEntities();
            let anyEnemyMoved = false;

            if (playerPos) {
                const pBoxMoved = this._pushCircleOutOfBoxes(playerPos, playerRadius, staticBoxes);
                const pVehMoved = this._pushCircleOutOfCylinders(playerPos, playerRadius, vehicleCyls);
                if (pBoxMoved || pVehMoved) {
                    if (pm && pm.position && pm.position !== playerPos) {
                        pm.position.x = playerPos.x;
                        pm.position.z = playerPos.z;
                    }
                    if (moveRes && moveRes.position && moveRes.position !== playerPos) {
                        moveRes.position.x = playerPos.x;
                        moveRes.position.z = playerPos.z;
                    }
                }
            }

            if (activeEntities.length === 0) return false;

            for (let iter = 0; iter < 2; iter = iter + 1) {
                for (let i = 0; i < activeEntities.length; i = i + 1) {
                    const a = activeEntities[i];
                    let movedA = false;

                    if (this._pushCircleOutOfBoxes(a.pos, enemyRadius, staticBoxes)) movedA = true;
                    if (this._pushCircleOutOfCylinders(a.pos, enemyRadius, vehicleCyls)) movedA = true;

                    for (let j = i + 1; j < activeEntities.length; j = j + 1) {
                        const b = activeEntities[j];
                        const dx = b.pos.x - a.pos.x;
                        const dz = b.pos.z - a.pos.z;
                        const minDist = enemyRadius * 2;
                        const distSq = dx * dx + dz * dz;
                        if (distSq < minDist * minDist) {
                            const dist = Math.sqrt(Math.max(distSq, 1e-6));
                            const overlap = (minDist - dist) * 0.5;
                            const nx = dx / dist;
                            const nz = dz / dist;
                            a.pos.x -= nx * overlap;
                            a.pos.z -= nz * overlap;
                            b.pos.x += nx * overlap;
                            b.pos.z += nz * overlap;
                            movedA = true;
                            anyEnemyMoved = true;
                            this._syncEntityTransform(b.raw, b.pos);
                            this._syncEntityTransform(b.target, b.pos);
                        }
                    }

                    if (playerPos) {
                        const dx = a.pos.x - playerPos.x;
                        const dz = a.pos.z - playerPos.z;
                        const minDist = playerRadius + enemyRadius;
                        const distSq = dx * dx + dz * dz;
                        if (distSq < minDist * minDist) {
                            const dist = Math.sqrt(Math.max(distSq, 1e-6));
                            const overlap = minDist - dist;
                            const nx = dx / dist;
                            const nz = dz / dist;
                            a.pos.x += nx * overlap * 0.72;
                            a.pos.z += nz * overlap * 0.72;
                            playerPos.x -= nx * overlap * 0.28;
                            playerPos.z -= nz * overlap * 0.28;
                            movedA = true;
                            if (pm && pm.position && pm.position !== playerPos) {
                                pm.position.x = playerPos.x;
                                pm.position.z = playerPos.z;
                            }
                            if (moveRes && moveRes.position && moveRes.position !== playerPos) {
                                moveRes.position.x = playerPos.x;
                                moveRes.position.z = playerPos.z;
                            }
                        }
                    }

                    if (movedA) {
                        anyEnemyMoved = true;
                        this._syncEntityTransform(a.raw, a.pos);
                        this._syncEntityTransform(a.target, a.pos);
                    }
                }
            }

            return anyEnemyMoved;
        }

        _enforceStrictLegRotation(s) {
            if (!s) return;
            syncCompactEnemyGaitAfterStep([s], this._legBaselineBySoldier);
        }

        _computeDirectFootZ(s, footPos, hipLocalY, kneeLocalY) {
            if (!footPos) return 0;
            const dy = footPos.y - hipLocalY;
            const dx = footPos.x;
            const dz = footPos.z;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const thighLen = Math.abs(hipLocalY - kneeLocalY) || 0.42;
            const shinLen = 0.42;
            const maxReach = thighLen + shinLen - 0.01;
            if (dist >= maxReach) {
                return Math.atan2(dz, -dy);
            }
            const cosAlpha = clamp((thighLen * thighLen + dist * dist - shinLen * shinLen) / (2 * thighLen * dist), -1, 1);
            const alpha = Math.acos(cosAlpha);
            return Math.atan2(dz, -dy) - alpha;
        }

        _solveDirectTwoBoneKnee(s, legSign, footPos, hipLocalY, kneeLocalY) {
            if (!footPos) return { hipX: 0, kneeX: 0 };
            const dy = footPos.y - hipLocalY;
            const dx = footPos.x;
            const dz = footPos.z;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const thighLen = Math.abs(hipLocalY - kneeLocalY) || 0.42;
            const shinLen = 0.42;
            const maxReach = thighLen + shinLen - 0.01;
            const clampedDist = clamp(dist, 0.12, maxReach);
            const cosBeta = clamp((thighLen * thighLen + shinLen * shinLen - clampedDist * clampedDist) / (2 * thighLen * shinLen), -1, 1);
            const beta = Math.acos(cosBeta);
            const kneeX = -(Math.PI - beta);
            const cosAlpha = clamp((thighLen * thighLen + clampedDist * clampedDist - shinLen * shinLen) / (2 * thighLen * clampedDist), -1, 1);
            const alpha = Math.acos(cosAlpha);
            const hipX = Math.atan2(dz, -dy) + alpha;
            return { hipX, kneeX };
        }

        _enforceIKFloorAndFootContact(s) {
            if (!s) return;
            syncCompactEnemyGaitAfterStep([s], this._legBaselineBySoldier);
        }

        _applyContinuousLegDrive(soldiers, dt) {
            syncCompactEnemyGaitAfterStep(soldiers, this._legBaselineBySoldier);
        }

        _amplifyThighPushBack(soldiers) {
            syncCompactEnemyGaitAfterStep(soldiers, this._legBaselineBySoldier);
        }

        _syncEnemyMatricesAfterIk(soldiers) {
            syncCompactEnemyGaitAfterStep(soldiers, this._legBaselineBySoldier);
        }

        _updateEnemySimulation(dt, playerCtx, moveRes) {
            const aiMod = TacticalWarfare.EnemyTacticalAI;
            const locoMod = TacticalWarfare.EnemyWarzoneLocomotion;
            const meshMgr = TacticalWarfare.EnemySoldierMesh;

            // 1. 先讓 30 號戰術小隊 AI 依多層感官、小隊總監、FSM 與 27-IK 速度走廊整合器更新完整狀態與位移
            if (aiMod && typeof aiMod.update === 'function') {
                aiMod.update(dt, playerCtx);
            }

            // 2. 若敵軍受 30 號戰術小隊 AI 管轄且處於存活交戰/機動狀態，完整保留 30 號模組輸出的位置、速度走廊、蹲姿、翻滾、衝刺與併步狀態
            if (locoMod && typeof locoMod.update === 'function') {
                const snapList = (meshMgr && typeof meshMgr.getAllSoldiers === 'function')
                    ? meshMgr.getAllSoldiers().map((s) => {
                        const ag = aiMod && typeof aiMod.getAgent === 'function' ? aiMod.getAgent(s.id) : null;
                        const aiSt = aiMod && typeof aiMod.getEnemyState === 'function' ? aiMod.getEnemyState(s.id) : null;
                        const pose = s && s.tacticalPose ? s.tacticalPose : null;
                        const aiManaged = Boolean(ag && ag.alive && ag.hp > 0);
                        const keepAiMotion = Boolean(
                            aiManaged ||
                            (ag && (ag.isCrabStrafing || ag.crabGaitActive || ag.isStrafing || ag.isRolling || ag.isSprinting || ag.hasDirectSight || ag.hasLineOfSight || (ag.lastKnownPlayerPos && ag.memoryTimer > 0))) ||
                            (aiSt && (aiSt.isCrabStrafing || aiSt.isStrafing || aiSt.isRolling || aiSt.isSprinting || aiSt.hasDirectSight || aiSt.hasLineOfSight || aiSt.hasTarget))
                        );

                        const horizSpeed = ag && typeof ag.horizontalSpeed === 'number'
                            ? ag.horizontalSpeed
                            : (pose && typeof pose.speed === 'number' ? pose.speed : (typeof s.moveSpeed === 'number' ? s.moveSpeed : 0));
                        const fwdSpeed = ag && typeof ag.forwardSpeed === 'number'
                            ? ag.forwardSpeed
                            : (pose && typeof pose.forwardSpeed === 'number' ? pose.forwardSpeed : (typeof s.forwardSpeed === 'number' ? s.forwardSpeed : undefined));
                        const latSpeed = ag && typeof ag.lateralSpeed === 'number'
                            ? ag.lateralSpeed
                            : (pose && typeof pose.lateralSpeed === 'number' ? pose.lateralSpeed : (typeof s.rightSpeed === 'number' ? s.rightSpeed : 0));
                        const isCrab = Boolean(
                            (ag && (ag.crabGaitActive || ag.isCrabStrafing || ag.isStrafing)) ||
                            (aiSt && (aiSt.isCrabStrafing || aiSt.isStrafing)) ||
                            (pose && pose.isCrabStrafing) ||
                            s.isStrafing
                        );
                        const isSprint = Boolean(
                            (ag && ag.isSprinting) ||
                            (aiSt && aiSt.isSprinting) ||
                            (pose && pose.isSprinting) ||
                            s.isSprinting
                        );
                        const isCrouch = Boolean(
                            (ag && ag.isCrouching) ||
                            (aiSt && aiSt.isCrouching) ||
                            (pose && pose.isCrouching) ||
                            s.isCrouching
                        );

                        return {
                            soldier: s,
                            keepAiStrafe: keepAiMotion,
                            pos: s && s.position ? { x: s.position.x, y: s.position.y, z: s.position.z } : null,
                            vel: ag && ag.velocity
                                ? { x: ag.velocity.x || 0, y: ag.velocity.y || 0, z: ag.velocity.z || 0 }
                                : (s && s.velocity ? { x: s.velocity.x || 0, y: s.velocity.y || 0, z: s.velocity.z || 0 } : { x: 0, y: 0, z: 0 }),
                            speed: horizSpeed,
                            forwardSpeed: fwdSpeed,
                            rightSpeed: latSpeed,
                            isStrafing: isCrab,
                            isCrouching: isCrouch,
                            isSprinting: isSprint,
                            isRunning: typeof s.isRunning === 'boolean' ? s.isRunning : isSprint,
                            isWalking: typeof s.isWalking === 'boolean' ? s.isWalking : (!isSprint && horizSpeed > 0.08),
                            yaw: ag && typeof ag.yaw === 'number' ? ag.yaw : (s && typeof s.yaw === 'number' ? s.yaw : 0)
                        };
                    })
                    : [];

                locoMod.update(dt, playerCtx);

                for (let i = 0; i < snapList.length; i = i + 1) {
                    const item = snapList[i];
                    const s = item.soldier;
                    if (!s || s.alive === false) continue;

                    if (item.keepAiStrafe && item.pos) {
                        s.position.x = item.pos.x;
                        s.position.y = item.pos.y;
                        s.position.z = item.pos.z;
                        s.velocity = item.vel;
                        s.moveSpeed = item.speed;
                        if (typeof item.forwardSpeed === 'number') {
                            s.forwardSpeed = item.forwardSpeed;
                        }
                        s.rightSpeed = item.rightSpeed;
                        s.isStrafing = item.isStrafing;
                        s.isCrouching = item.isCrouching;
                        if (typeof item.isSprinting === 'boolean') {
                            s.isSprinting = item.isSprinting;
                        }
                        if (typeof item.isRunning === 'boolean') {
                            s.isRunning = item.isRunning;
                        }
                        if (typeof item.isWalking === 'boolean') {
                            s.isWalking = item.isWalking;
                        }
                        s.yaw = item.yaw;
                        s.facingYaw = item.yaw;
                        if (s.rotation && typeof s.rotation.y === 'number') {
                            s.rotation.y = item.yaw;
                        }
                        if (s.rootGroup && s.rootGroup.position) {
                            s.rootGroup.position.set(s.position.x, s.position.y, s.position.z);
                            s.rootGroup.rotation.y = item.yaw;
                        }
                    } else {
                        const curVx = s.velocity && typeof s.velocity.x === 'number' ? s.velocity.x : 0;
                        const curVz = s.velocity && typeof s.velocity.z === 'number' ? s.velocity.z : 0;
                        if (Math.hypot(curVx, curVz) < 0.05 && Math.hypot(item.vel.x, item.vel.z) >= 0.05) {
                            s.velocity = item.vel;
                        }
                        if (typeof s.yaw !== 'number' || Number.isNaN(s.yaw)) {
                            s.yaw = item.yaw;
                        }
                    }
                }
            }

            // 3. 同步士兵實體外觀與狀態
            if (meshMgr && typeof meshMgr.update === 'function') {
                meshMgr.update(dt);
            }

            // 4. 更新上下半身 IK 瞄準、重心轉移與 MW19 鎖地式戰術橫移步態
            this._updateEnemyUpperLowerIK(dt, playerCtx);

            // 5. 解析角色與環境/彼此碰撞並回寫矩陣
            const enemyMovedByCollision = this._resolveCharacterEntityCollisions(moveRes);
            if (enemyMovedByCollision && meshMgr && typeof meshMgr.getAllSoldiers === 'function') {
                this._syncEnemyMatricesAfterIk(meshMgr.getAllSoldiers());
            }
        }

        _updateEnemyUpperLowerIK(dt, playerCtx) {
            const ikMod = TacticalWarfare.EnemyUpperLowerIK;
            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            if (!ikMod || typeof ikMod.updateBatch !== 'function' || !meshMgr || typeof meshMgr.getAllSoldiers !== 'function') {
                return;
            }

            const soldiers = meshMgr.getAllSoldiers();
            if (!Array.isArray(soldiers) || soldiers.length === 0) return;

            const fallbackAimTarget = (playerCtx && (playerCtx.eyePosition || playerCtx.position)) || null;
            const playerAlive = !playerCtx || playerCtx.alive !== false;
            const contextsById = new Map();
            const aiMod = TacticalWarfare.EnemyTacticalAI;
            const locoMod = TacticalWarfare.EnemyWarzoneLocomotion;

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s || s.alive === false || !s.id) continue;

                let aiState = null;
                let rawAgent = null;
                if (aiMod) {
                    if (typeof aiMod.getAgent === 'function') {
                        rawAgent = aiMod.getAgent(s.id);
                    }
                    if (typeof aiMod.getEnemyState === 'function') {
                        aiState = aiMod.getEnemyState(s.id);
                    } else if (rawAgent) {
                        aiState = rawAgent;
                    } else if (aiMod.states && typeof aiMod.states.get === 'function') {
                        aiState = aiMod.states.get(s.id);
                    } else if (aiMod.enemies && typeof aiMod.enemies.get === 'function') {
                        aiState = aiMod.enemies.get(s.id);
                    }
                }

                // 優先讀取 30 號模組 IK27RuntimeBridge 寫入的結構化 tacticalPose
                const tacticalPose = (s.tacticalPose && typeof s.tacticalPose === 'object')
                    ? s.tacticalPose
                    : (s.userData && s.userData.tacticalPose ? s.userData.tacticalPose : null);

                let locoState = null;
                if (locoMod) {
                    if (typeof locoMod.getEnemyState === 'function') {
                        locoState = locoMod.getEnemyState(s.id);
                    } else if (locoMod.states && typeof locoMod.states.get === 'function') {
                        locoState = locoMod.states.get(s.id);
                    } else if (locoMod.enemies && typeof locoMod.enemies.get === 'function') {
                        locoState = locoMod.enemies.get(s.id);
                    }
                }

                let rawVel = this._resolveEntityVel(s)
                    || (rawAgent && rawAgent.velocity)
                    || (tacticalPose && (tacticalPose.worldVelocity || tacticalPose.velocity))
                    || (aiState && (aiState.velocity || aiState.vel))
                    || (locoState && (locoState.velocity || locoState.vel))
                    || null;

                let moveSpeed = typeof s.moveSpeed === 'number' && !Number.isNaN(s.moveSpeed) ? s.moveSpeed : 0;
                if (rawAgent && typeof rawAgent.horizontalSpeed === 'number' && rawAgent.horizontalSpeed > moveSpeed) {
                    moveSpeed = rawAgent.horizontalSpeed;
                }
                if (tacticalPose && typeof tacticalPose.horizontalSpeed === 'number' && tacticalPose.horizontalSpeed > moveSpeed) {
                    moveSpeed = tacticalPose.horizontalSpeed;
                }
                if (aiState && typeof aiState.speed === 'number' && !Number.isNaN(aiState.speed) && aiState.speed > moveSpeed) {
                    moveSpeed = aiState.speed;
                }
                if (locoState && typeof locoState.speed === 'number' && !Number.isNaN(locoState.speed) && locoState.speed > moveSpeed) {
                    moveSpeed = locoState.speed;
                }
                if (rawVel && typeof rawVel.x === 'number' && typeof rawVel.z === 'number') {
                    const horiz = Math.hypot(rawVel.x, rawVel.z);
                    if (horiz > moveSpeed) moveSpeed = horiz;
                }

                const isCrouching = Boolean(
                    s.isCrouching ||
                    (tacticalPose && tacticalPose.isCrouching) ||
                    (rawAgent && rawAgent.isCrouching) ||
                    (aiState && aiState.isCrouching) ||
                    (locoState && locoState.isCrouching)
                );
                const isRolling = Boolean(
                    s.isRolling ||
                    (tacticalPose && tacticalPose.isRolling) ||
                    (rawAgent && rawAgent.isRolling) ||
                    (aiState && aiState.isRolling)
                );
                const isSliding = Boolean(
                    s.isSliding ||
                    isRolling ||
                    (aiState && aiState.isSliding) ||
                    (locoState && locoState.isSliding)
                );

                const forcedStrafing = Boolean(
                    s.isStrafing ||
                    (tacticalPose && tacticalPose.isCrabStrafing) ||
                    (rawAgent && (rawAgent.crabGaitActive || rawAgent.isCrabStrafing)) ||
                    (aiState && (aiState.isCrabStrafing || aiState.isStrafing))
                );
                const explicitSprinting = Boolean(
                    s.isSprinting ||
                    (tacticalPose && tacticalPose.isSprinting) ||
                    (rawAgent && rawAgent.isSprinting) ||
                    (aiState && (aiState.isSprinting || aiState.sprinting)) ||
                    (locoState && (locoState.isSprinting || locoState.sprinting))
                );
                const explicitRunning = Boolean(
                    s.isRunning ||
                    (aiState && (aiState.isRunning || aiState.running)) ||
                    (locoState && (locoState.isRunning || locoState.running))
                );
                const explicitRun = explicitSprinting || explicitRunning;
                const explicitWalk = Boolean(
                    s.isWalking ||
                    (aiState && (aiState.isWalking || aiState.walking)) ||
                    (locoState && (locoState.isWalking || locoState.walking))
                );
                const movingFlag = Boolean(
                    s.isMoving ||
                    (rawAgent && rawAgent.isMoving) ||
                    forcedStrafing ||
                    explicitRun ||
                    explicitWalk ||
                    (aiState && (aiState.isMoving || aiState.moving)) ||
                    (locoState && (locoState.isMoving || locoState.moving))
                );
                if (moveSpeed <= 0.05 && movingFlag) {
                    moveSpeed = resolveEnemyFallbackMoveSpeed(isCrouching, explicitRun, explicitWalk);
                }

                const yaw = (rawAgent && typeof rawAgent.yaw === 'number')
                    ? rawAgent.yaw
                    : ((s.rootGroup && s.rootGroup.rotation && typeof s.rootGroup.rotation.y === 'number')
                        ? s.rootGroup.rotation.y
                        : (typeof s.yaw === 'number' ? s.yaw : 0));

                const fwdX = -Math.sin(yaw);
                const fwdZ = -Math.cos(yaw);
                const rightX = Math.cos(yaw);
                const rightZ = -Math.sin(yaw);

                const ikState = (ikMod && ikMod._states && typeof ikMod._states.get === 'function')
                    ? ikMod._states.get(s.id)
                    : null;
                const fallbackStrafeDir = (ikState && typeof ikState.crabDir === 'number' && ikState.crabDir !== 0)
                    ? (ikState.crabDir >= 0 ? 1 : -1)
                    : 1;
                const strafeDirSign = (rawAgent && typeof rawAgent.strafeDir === 'number' && rawAgent.strafeDir !== 0)
                    ? (rawAgent.strafeDir >= 0 ? 1 : -1)
                    : ((aiState && typeof aiState.strafeDir === 'number' && aiState.strafeDir !== 0)
                        ? (aiState.strafeDir >= 0 ? 1 : -1)
                        : (typeof s.rightSpeed === 'number' && Math.abs(s.rightSpeed) > 0.05
                            ? (s.rightSpeed >= 0 ? 1 : -1)
                            : (aiState && typeof aiState.rightSpeed === 'number' && Math.abs(aiState.rightSpeed) > 0.05
                                ? (aiState.rightSpeed >= 0 ? 1 : -1)
                                : fallbackStrafeDir)));

                if ((!rawVel || Math.hypot(rawVel.x || 0, rawVel.z || 0) <= 0.05) && moveSpeed > 0.05) {
                    if (forcedStrafing) {
                        rawVel = {
                            x: rightX * strafeDirSign * moveSpeed,
                            z: rightZ * strafeDirSign * moveSpeed
                        };
                    } else {
                        rawVel = {
                            x: fwdX * moveSpeed,
                            z: fwdZ * moveSpeed
                        };
                    }
                }

                const vx = rawVel && typeof rawVel.x === 'number' ? rawVel.x : 0;
                const vz = rawVel && typeof rawVel.z === 'number' ? rawVel.z : 0;
                const forwardSpeed = (rawAgent && typeof rawAgent.forwardSpeed === 'number')
                    ? rawAgent.forwardSpeed
                    : ((tacticalPose && typeof tacticalPose.forwardSpeed === 'number')
                        ? tacticalPose.forwardSpeed
                        : (vx * fwdX + vz * fwdZ));
                let rightSpeed = (rawAgent && typeof rawAgent.lateralSpeed === 'number')
                    ? rawAgent.lateralSpeed
                    : ((tacticalPose && typeof tacticalPose.lateralSpeed === 'number')
                        ? tacticalPose.lateralSpeed
                        : (vx * rightX + vz * rightZ));

                if (Math.abs(rightSpeed) <= 0.05) {
                    if (typeof s.rightSpeed === 'number' && Math.abs(s.rightSpeed) > 0.05) {
                        rightSpeed = s.rightSpeed;
                    } else if (aiState && typeof aiState.rightSpeed === 'number' && Math.abs(aiState.rightSpeed) > 0.05) {
                        rightSpeed = aiState.rightSpeed;
                    } else if (forcedStrafing && moveSpeed > 0.08) {
                        // 保留真實 moveSpeed 以確保 27 距離驅動步頻與地面位移同步（不強灌 2.0 造成滑步）
                        rightSpeed = strafeDirSign * moveSpeed;
                    }
                }

                const isMoving = movingFlag || moveSpeed > 0.08 || isSliding;
                const isCrab = classifyCrabFromSpeeds(isMoving, forwardSpeed, rightSpeed, forcedStrafing);
                const isForward = isMoving && !isCrab;
                const isBackward = false;

                // 依據 30 號模組感官與記憶預判決定真實視線與瞄準目標，避免喪失視線時穿牆鎖頭
                const resolvedAimTarget =
                    (tacticalPose && tacticalPose.aimTarget) ||
                    (rawAgent && rawAgent.desiredLookPos) ||
                    (aiState && (aiState.predictedTargetPos || aiState.lastKnownPlayerPos)) ||
                    fallbackAimTarget;

                const isReloading = Boolean(
                    s.isReloading ||
                    (tacticalPose && tacticalPose.isReloading) ||
                    (rawAgent && rawAgent.isReloading) ||
                    (aiState && aiState.isReloading)
                );

                const aiAware = (tacticalPose && typeof tacticalPose.isAiming === 'boolean')
                    ? tacticalPose.isAiming
                    : (aiState
                        ? Boolean(
                            aiState.hasDirectSight === true ||
                            aiState.hasTarget === true ||
                            aiState.hasLineOfSight === true ||
                            (aiState.lastKnownPlayerPos && aiState.memoryTimer > 0) ||
                            aiState.alertLevel === 'combat' ||
                            aiState.alertLevel === 'alert' ||
                            (aiState.hasTarget !== false && aiState.alerted !== false)
                        )
                        : true);
                const hasTarget = Boolean(
                    resolvedAimTarget &&
                    !isReloading &&
                    !isRolling &&
                    !(tacticalPose && tacticalPose.isBlinded) &&
                    (playerAlive || (tacticalPose && tacticalPose.aimTarget)) &&
                    aiAware
                );

                const peekSideVal = typeof s.peekSide === 'number'
                    ? s.peekSide
                    : ((tacticalPose && typeof tacticalPose.peekSide === 'number')
                        ? tacticalPose.peekSide
                        : ((aiState && typeof aiState.peekSide === 'number') ? aiState.peekSide : 0));
                const isPeeking = Boolean(
                    s.isPeeking ||
                    (tacticalPose && (tacticalPose.peekSide !== 0 || (tacticalPose.peekWeight || 0) > 0.15)) ||
                    (aiState && (aiState.isPeeking || aiState.peek || (aiState.coverSubstate && aiState.coverSubstate.indexOf('peek') === 0))) ||
                    (locoState && (locoState.isPeeking || locoState.peek))
                );

                contextsById.set(s.id, {
                    id: s.id,
                    yaw: yaw,
                    moveSpeed: moveSpeed,
                    speedRatio: clamp(moveSpeed / 3.8, 0, 1.25),
                    velocity: rawVel,
                    moveVelocity: rawVel,
                    forwardSpeed: forwardSpeed,
                    rightSpeed: rightSpeed,
                    isMoving: isMoving,
                    isForward: isForward,
                    isBackward: isBackward,
                    isStrafing: forcedStrafing,
                    // 僅於顯式橫移時傳遞強制 isCrab；一般斜向移動交由 27 透過 forwardSpeed/rightSpeed 計算連續 crabWeight
                    isCrab: forcedStrafing && isCrab,
                    isCrouching: isCrouching,
                    crouchWeight: tacticalPose && typeof tacticalPose.crouchWeight === 'number'
                        ? tacticalPose.crouchWeight
                        : (isCrouching ? 1 : 0),
                    isSliding: isSliding,
                    isRolling: isRolling,
                    rollProgress: tacticalPose && typeof tacticalPose.rollProgress === 'number' ? tacticalPose.rollProgress : 0,
                    isReloading: isReloading,
                    reloadProgress: tacticalPose && typeof tacticalPose.reloadProgress === 'number' ? tacticalPose.reloadProgress : 0,
                    isBlindFiring: Boolean(s.isBlindFiring || (tacticalPose && tacticalPose.isBlindFiring)),
                    isSprinting: Boolean(isForward && !isCrouching && !isSliding && explicitSprinting && !explicitWalk),
                    isRunning: Boolean(isForward && !isCrouching && !isSliding && explicitRun && !explicitWalk),
                    isWalking: Boolean(isForward && !isCrouching && !isSliding && explicitWalk && !explicitRun),
                    isPeeking: isPeeking,
                    peekSide: peekSideVal || 1,
                    peekWeight: tacticalPose && typeof tacticalPose.peekWeight === 'number'
                        ? tacticalPose.peekWeight
                        : (isPeeking ? 1 : 0),
                    aimWeight: tacticalPose && typeof tacticalPose.aimWeight === 'number'
                        ? tacticalPose.aimWeight
                        : (hasTarget ? 1 : 0),
                    aimPitch: tacticalPose && typeof tacticalPose.aimPitch === 'number' ? tacticalPose.aimPitch : 0,
                    suppressionLevel: tacticalPose && typeof tacticalPose.suppressionLevel === 'number'
                        ? tacticalPose.suppressionLevel
                        : (aiState && typeof aiState.suppressionLevel === 'number' ? aiState.suppressionLevel : 0),
                    activeGesture: (tacticalPose && tacticalPose.gesture) || s.activeGesture || 'none',
                    nvgDeployed: Boolean(
                        s.nvgDeployed ||
                        (aiState && aiState.nvgDeployed) ||
                        (locoState && locoState.nvgDeployed)
                    ),
                    hasTarget: hasTarget,
                    aimTarget: hasTarget ? resolvedAimTarget : null,
                    lookTarget: (tacticalPose && tacticalPose.lookTarget) || (hasTarget ? resolvedAimTarget : null),
                    playerCtx: playerCtx || null
                });
            }

            ikMod.updateBatch(dt, contextsById);
            this._syncEnemyMatricesAfterIk(soldiers);
        }

        _syncMapForCurrentState(force) {
            const bldgMod = TacticalWarfare.MapBuildings;
            const terrainMod = TacticalWarfare.MapTerrainGround;
            const propsMod = TacticalWarfare.MapPropsCovers;
            if (!bldgMod && !terrainMod && !propsMod) return;

            const isRange = this._isFiringRangeMode();
            const rawMapId = GameState && typeof GameState.get === 'function'
                ? GameState.get('world.mapId', 'warzone_ruined_street')
                : 'warzone_ruined_street';
            const targetMapId = isRange ? 'firing_range' : (rawMapId || 'warzone_ruined_street');

            const currentBldgMap = bldgMod && (bldgMod.currentMapId || bldgMod.mapId);
            const currentTerrainMap = terrainMod && (terrainMod.currentMapId || terrainMod.mapId);
            const currentPropsMap = propsMod && (propsMod.currentMapId || propsMod.mapId);

            if (force || currentBldgMap !== targetMapId) {
                if (bldgMod && typeof bldgMod.loadMap === 'function') {
                    bldgMod.loadMap(targetMapId);
                } else if (bldgMod && typeof bldgMod.buildMap === 'function') {
                    bldgMod.buildMap(targetMapId);
                } else if (bldgMod && typeof bldgMod.setMap === 'function') {
                    bldgMod.setMap(targetMapId);
                }
            }

            if (force || currentTerrainMap !== targetMapId) {
                if (terrainMod && typeof terrainMod.loadMap === 'function') {
                    terrainMod.loadMap(targetMapId);
                } else if (terrainMod && typeof terrainMod.setMap === 'function') {
                    terrainMod.setMap(targetMapId);
                }
            }

            if (force || currentPropsMap !== targetMapId) {
                if (propsMod && typeof propsMod.loadMap === 'function') {
                    propsMod.loadMap(targetMapId);
                } else if (propsMod && typeof propsMod.buildMap === 'function') {
                    propsMod.buildMap(targetMapId);
                } else if (propsMod && typeof propsMod.setMap === 'function') {
                    propsMod.setMap(targetMapId);
                }
            }

            if (isRange) {
                if (propsMod && typeof propsMod.spawnFiringRangeTargets === 'function') {
                    propsMod.spawnFiringRangeTargets();
                } else if (propsMod && typeof propsMod.buildFiringRange === 'function') {
                    propsMod.buildFiringRange();
                }
            }

            // 地圖與掩體刷新後，同步通知 30 號戰術 AI 重建掩體快取
            if ((force || currentBldgMap !== targetMapId || currentPropsMap !== targetMapId) &&
                TacticalWarfare.EnemyTacticalAI &&
                typeof TacticalWarfare.EnemyTacticalAI._refreshEnvironmentCache === 'function') {
                TacticalWarfare.EnemyTacticalAI._refreshEnvironmentCache();
            }
        }

        _syncLobbyShowcaseAttachments(force) {
            const lobby3d = TacticalWarfare.UiLobby3d;
            if (!lobby3d || typeof lobby3d.syncAttachments !== 'function') return;

            let opticId = 'iron_sights';
            let laserId = 'none';
            if (GameState && typeof GameState.get === 'function') {
                opticId = GameState.get('gunsmith.optic', null)
                    || GameState.get('gunsmith.attachments.optic', null)
                    || 'iron_sights';
                laserId = GameState.get('gunsmith.laser', null)
                    || GameState.get('gunsmith.attachments.laser', null)
                    || 'none';
            }

            if (force || opticId !== this._lastOpticId || laserId !== this._lastLaserId) {
                this._lastOpticId = opticId;
                this._lastLaserId = laserId;
                lobby3d.syncAttachments({
                    weaponId: this._activeWeaponId,
                    optic: opticId,
                    laser: laserId
                });
            }
        }

        _ensureHandsController(scene, camera, weaponCamera) {
            const ctrl = TacticalWarfare.TacticalHandsController || TacticalWarfare.FpHandsController || null;
            if (!ctrl) return null;
            if (!ctrl.initialized && typeof ctrl.init === 'function') {
                ctrl.init({
                    scene: scene,
                    camera: camera,
                    weaponCamera: weaponCamera || camera
                });
            }
            return ctrl;
        }

        _setHandsVisible(visible) {
            const vis = Boolean(visible);
            const ctrl = TacticalWarfare.TacticalHandsController || TacticalWarfare.FpHandsController || null;
            if (ctrl) {
                if (typeof ctrl.setVisible === 'function') {
                    ctrl.setVisible(vis);
                }
                if (ctrl.rootGroup) {
                    ctrl.rootGroup.visible = vis;
                }
                if (ctrl.group) {
                    ctrl.group.visible = vis;
                }
            }
        }

        _applyActiveWeaponVisibility(weaponId, opts) {
            const targetId = weaponId || 'M4A1';
            this._activeWeaponId = targetId;

            const entries = this._getWeaponEntries();
            for (let i = 0; i < entries.length; i = i + 1) {
                const entry = entries[i];
                const isSelected = entry.id === targetId;
                if (typeof entry.mod.setVisible === 'function') {
                    entry.mod.setVisible(isSelected);
                }
                if (entry.mod.rootGroup) {
                    entry.mod.rootGroup.visible = isSelected;
                }
                if (isSelected && opts && opts.fastDraw && typeof entry.mod.triggerFastDraw === 'function') {
                    entry.mod.triggerFastDraw();
                }
            }

            if (TacticalWarfare.WeaponOpticsLaser && typeof TacticalWarfare.WeaponOpticsLaser.setWeapon === 'function') {
                TacticalWarfare.WeaponOpticsLaser.setWeapon(targetId);
            }

            const ctrl = TacticalWarfare.TacticalHandsController || TacticalWarfare.FpHandsController || null;
            if (ctrl && typeof ctrl.setActiveWeapon === 'function') {
                ctrl.setActiveWeapon(targetId, opts);
            }
        }

        _syncPlayerMovementState(moveRes, rawSprint, bobArg, dt) {
            const pm = TacticalWarfare.PlayerMovement || {};
            const speed = moveRes && typeof moveRes.speed === 'number'
                ? moveRes.speed
                : (typeof pm.currentSpeed === 'number' ? pm.currentSpeed : 0);
            const isCrouching = Boolean((moveRes && moveRes.isCrouching) || pm.isCrouching);
            const isProne = Boolean((moveRes && moveRes.isProne) || pm.isProne);
            const isSliding = Boolean((moveRes && moveRes.isSliding) || pm.isSliding);
            const isDiving = Boolean((moveRes && moveRes.isDiving) || pm.isDiving);
            const isSprinting = Boolean(rawSprint && !isCrouching && !isProne && !this._isAiming && speed > 2.8);

            const targetRatio = clamp(speed / 5.4, 0, 1.35);
            this._smoothSpeedRatio = lerp(this._smoothSpeedRatio, targetRatio, 1 - Math.exp(-14 * dt));

            if (isSprinting) {
                this._spearPhase += dt * (9.5 + this._smoothSpeedRatio * 3.2);
            } else {
                this._spearPhase = 0;
            }
            const spearThrust = isSprinting ? spearCycleWave(this._spearPhase) : 0;

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('player', {
                    isMoving: speed > 0.1,
                    isSprinting: isSprinting,
                    isCrouching: isCrouching,
                    isProne: isProne,
                    isSliding: isSliding,
                    isDiving: isDiving,
                    speed: speed
                }, true);
            }

            return {
                speed: speed,
                speedRatio: this._smoothSpeedRatio,
                spearThrust: spearThrust,
                isSprinting: isSprinting,
                isCrouching: isCrouching,
                isProne: isProne,
                isSliding: isSliding,
                isDiving: isDiving,
                bobOffset: bobArg
            };
        }

        _clearEventSubscriptions() {
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                const unsub = this._unsubscribers[i];
                if (typeof unsub === 'function') {
                    unsub();
                }
            }
            this._unsubscribers = [];
        }

        init(options) {
            const opts = options || {};
            const resolvedView = this._resolveSceneAndCamera();
            const scene = opts.scene || resolvedView.scene;
            const camera = opts.camera || resolvedView.camera;
            const weaponCamera = opts.weaponCamera || resolvedView.weaponCamera;
            const showFpWeapons = Boolean(opts.showFpWeapons);

            if (TacticalWarfare.RendererCore && typeof TacticalWarfare.RendererCore.init === 'function' && !TacticalWarfare.RendererCore.initialized) {
                TacticalWarfare.RendererCore.init(opts.renderer || {});
            }

            if (TacticalWarfare.AtmosphereLighting && typeof TacticalWarfare.AtmosphereLighting.init === 'function' && !TacticalWarfare.AtmosphereLighting.initialized) {
                TacticalWarfare.AtmosphereLighting.init({ scene: scene });
            }

            if (TacticalWarfare.MapTerrainGround && typeof TacticalWarfare.MapTerrainGround.init === 'function' && !TacticalWarfare.MapTerrainGround.initialized) {
                TacticalWarfare.MapTerrainGround.init({ scene: scene });
            }

            if (TacticalWarfare.MapBuildings && typeof TacticalWarfare.MapBuildings.init === 'function' && !TacticalWarfare.MapBuildings.initialized) {
                TacticalWarfare.MapBuildings.init({ scene: scene, terrain: TacticalWarfare.MapTerrainGround });
            }

            if (TacticalWarfare.MapPropsCovers && typeof TacticalWarfare.MapPropsCovers.init === 'function' && !TacticalWarfare.MapPropsCovers.initialized) {
                TacticalWarfare.MapPropsCovers.init({ scene: scene, terrain: TacticalWarfare.MapTerrainGround });
            }

            if (TacticalWarfare.MapExplosivesPickups && typeof TacticalWarfare.MapExplosivesPickups.init === 'function' && !TacticalWarfare.MapExplosivesPickups.initialized) {
                TacticalWarfare.MapExplosivesPickups.init({
                    scene: scene,
                    terrain: TacticalWarfare.MapTerrainGround,
                    props: TacticalWarfare.MapPropsCovers
                });
            }

            if (TacticalWarfare.PhysicsCollision && typeof TacticalWarfare.PhysicsCollision.init === 'function' && !TacticalWarfare.PhysicsCollision.initialized) {
                TacticalWarfare.PhysicsCollision.init({
                    terrain: TacticalWarfare.MapTerrainGround,
                    buildings: TacticalWarfare.MapBuildings,
                    props: TacticalWarfare.MapPropsCovers
                });
            }

            if (TacticalWarfare.PlayerMovement && typeof TacticalWarfare.PlayerMovement.init === 'function' && !TacticalWarfare.PlayerMovement.initialized) {
                TacticalWarfare.PlayerMovement.init({
                    camera: camera,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: TacticalWarfare.MapTerrainGround
                });
            }

            if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.init === 'function' && !TacticalWarfare.CameraRigShake.initialized) {
                TacticalWarfare.CameraRigShake.init({ camera: camera });
            }

            const weaponEntries = this._getWeaponEntries();
            for (let i = 0; i < weaponEntries.length; i = i + 1) {
                const entry = weaponEntries[i];
                if (typeof entry.mod.init === 'function' && !entry.mod.initialized) {
                    entry.mod.init({
                        scene: scene,
                        camera: weaponCamera || camera
                    });
                }
            }

            if (TacticalWarfare.WeaponOpticsLaser && typeof TacticalWarfare.WeaponOpticsLaser.init === 'function' && !TacticalWarfare.WeaponOpticsLaser.initialized) {
                TacticalWarfare.WeaponOpticsLaser.init({
                    scene: scene,
                    camera: camera,
                    weaponCamera: weaponCamera || camera
                });
            }

            if (TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil.init === 'function' && !TacticalWarfare.BallisticsRecoil.initialized) {
                TacticalWarfare.BallisticsRecoil.init({
                    scene: scene,
                    camera: camera,
                    physics: TacticalWarfare.PhysicsCollision
                });
            }

            if (TacticalWarfare.WeaponController && typeof TacticalWarfare.WeaponController.init === 'function' && !TacticalWarfare.WeaponController.initialized) {
                TacticalWarfare.WeaponController.init({
                    ballistics: TacticalWarfare.BallisticsRecoil,
                    optics: TacticalWarfare.WeaponOpticsLaser
                });
            }

            if (TacticalWarfare.FpReloadInspect && typeof TacticalWarfare.FpReloadInspect.init === 'function' && !TacticalWarfare.FpReloadInspect.initialized) {
                TacticalWarfare.FpReloadInspect.init({});
            }

            if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.init === 'function' && !TacticalWarfare.VfxParticleEngine.initialized) {
                TacticalWarfare.VfxParticleEngine.init({ scene: scene });
            }

            if (TacticalWarfare.AudioProcedural && typeof TacticalWarfare.AudioProcedural.init === 'function' && !TacticalWarfare.AudioProcedural.initialized) {
                TacticalWarfare.AudioProcedural.init({});
            }

            if (TacticalWarfare.AudioFoleyEnv && typeof TacticalWarfare.AudioFoleyEnv.init === 'function' && !TacticalWarfare.AudioFoleyEnv.initialized) {
                TacticalWarfare.AudioFoleyEnv.init({
                    audioCore: TacticalWarfare.AudioProcedural,
                    terrain: TacticalWarfare.MapTerrainGround
                });
            }

            if (TacticalWarfare.EnemySoldierMesh && typeof TacticalWarfare.EnemySoldierMesh.init === 'function' && !TacticalWarfare.EnemySoldierMesh.initialized) {
                TacticalWarfare.EnemySoldierMesh.init({ scene: scene });
            }

            if (TacticalWarfare.EnemyUpperLowerIK && typeof TacticalWarfare.EnemyUpperLowerIK.init === 'function' && !TacticalWarfare.EnemyUpperLowerIK.initialized) {
                TacticalWarfare.EnemyUpperLowerIK.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh
                });
            }

            if (TacticalWarfare.EnemyWarzoneLocomotion && typeof TacticalWarfare.EnemyWarzoneLocomotion.init === 'function' && !TacticalWarfare.EnemyWarzoneLocomotion.initialized) {
                TacticalWarfare.EnemyWarzoneLocomotion.init({
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: TacticalWarfare.MapTerrainGround,
                    soldierManager: TacticalWarfare.EnemySoldierMesh
                });
            }

            if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.init === 'function') {
                TacticalWarfare.EnemyTacticalAI.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh,
                    locomotion: TacticalWarfare.EnemyWarzoneLocomotion,
                    upperLowerIK: TacticalWarfare.EnemyUpperLowerIK,
                    physics: TacticalWarfare.PhysicsCollision
                });
            }

            if (TacticalWarfare.PhysicsCollision && typeof TacticalWarfare.PhysicsCollision.setProviders === 'function') {
                TacticalWarfare.PhysicsCollision.setProviders({
                    getEnemyHitboxes: () => {
                        if (this._isFiringRangeMode()) return [];
                        const out = [];
                        const meshMgr = TacticalWarfare.EnemySoldierMesh;
                        if (!meshMgr || typeof meshMgr.getAllSoldiers !== 'function') return out;
                        const soldiers = meshMgr.getAllSoldiers();
                        for (let i = 0; i < soldiers.length; i = i + 1) {
                            const s = soldiers[i];
                            if (!s || !s.alive) continue;
                            const vol = typeof s.getHitVolumes === 'function' ? s.getHitVolumes() : null;
                            const pos = vol && vol.position ? vol.position : s.position;
                            if (!pos) continue;
                            const lowStanceDrop = s.isCrouching ? -0.32 : -0.16;
                            const head = vol && vol.head
                                ? vol.head
                                : { x: pos.x, y: pos.y + 1.65 + lowStanceDrop, z: pos.z - 0.03, radius: 0.21 };
                            const torso = vol && vol.torso
                                ? vol.torso
                                : { minY: pos.y + 0.10, maxY: pos.y + 1.46 + lowStanceDrop, radius: 0.50 };
                            const r = Math.max(torso.radius || 0.50, 0.48);
                            out.push({
                                zone: 'head',
                                active: true,
                                enemy: s,
                                center: { x: head.x, y: head.y, z: head.z },
                                radius: Math.max(head.radius || 0.19, 0.21)
                            });
                            out.push({
                                zone: 'torso',
                                active: true,
                                shape: 'box',
                                enemy: s,
                                box: {
                                    minX: pos.x - r,
                                    maxX: pos.x + r,
                                    minY: torso.minY,
                                    maxY: torso.maxY,
                                    minZ: pos.z - r,
                                    maxZ: pos.z + r
                                }
                            });
                        }
                        return out;
                    },
                    getExplosives: () => {
                        const propMod = TacticalWarfare.MapPropsCovers;
                        if (propMod && typeof propMod.getActiveExplosives === 'function') {
                            return propMod.getActiveExplosives();
                        }
                        const out = [];
                        const expMod = TacticalWarfare.MapExplosivesPickups || TacticalWarfare.MapPropsCovers;
                        if (!expMod) return out;
                        let list = null;
                        if (typeof expMod.getBarrels === 'function') list = expMod.getBarrels();
                        else if (typeof expMod.getExplosives === 'function') list = expMod.getExplosives();
                        else if (Array.isArray(expMod.barrels)) list = expMod.barrels;
                        else if (Array.isArray(expMod.explosives)) list = expMod.explosives;
                        if (!Array.isArray(list)) return out;
                        for (let i = 0; i < list.length; i = i + 1) {
                            const b = list[i];
                            if (!b || b.exploded || b.destroyed) continue;
                            const pos = b.position || (b.mesh && b.mesh.position);
                            if (!pos) continue;
                            out.push({
                                id: b.id,
                                exploded: false,
                                position: { x: pos.x, y: pos.y || 1.5, z: pos.z },
                                hitRadius: b.hitRadius || b.radius || 0.52,
                                raw: b
                            });
                        }
                        return out;
                    }
                });
            }

            if (TacticalWarfare.RagdollPhysics && typeof TacticalWarfare.RagdollPhysics.init === 'function' && !TacticalWarfare.RagdollPhysics.initialized) {
                TacticalWarfare.RagdollPhysics.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh,
                    terrain: TacticalWarfare.MapTerrainGround,
                    physics: TacticalWarfare.PhysicsCollision
                });
            }

            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.init === 'function' && !TacticalWarfare.UiHudCustomizer.initialized) {
                TacticalWarfare.UiHudCustomizer.init(opts.hudCustom || {});
            }

            if (TacticalWarfare.UiSettingsModal && typeof TacticalWarfare.UiSettingsModal.init === 'function' && !TacticalWarfare.UiSettingsModal.initialized) {
                TacticalWarfare.UiSettingsModal.init(opts.settingsModal || {});
            }

            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.init === 'function' && !TacticalWarfare.UiCombatHud.initialized) {
                TacticalWarfare.UiCombatHud.init(opts.combatHud || {});
            }

            if (TacticalWarfare.UiKillfeedScore && typeof TacticalWarfare.UiKillfeedScore.init === 'function' && !TacticalWarfare.UiKillfeedScore.initialized) {
                TacticalWarfare.UiKillfeedScore.init(opts.killfeed || {});
            }

            if (TacticalWarfare.UiLobby3d && typeof TacticalWarfare.UiLobby3d.init === 'function' && !TacticalWarfare.UiLobby3d.initialized) {
                TacticalWarfare.UiLobby3d.init({
                    scene: scene,
                    camera: camera
                });
            }

            if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.init === 'function' && !TacticalWarfare.GameModeManager.initialized) {
                TacticalWarfare.GameModeManager.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh,
                    enemyAI: TacticalWarfare.EnemyTacticalAI,
                    terrain: TacticalWarfare.MapTerrainGround,
                    mode: opts.mode || 'wave_survival'
                });
            }

            this._bindEvents();
            this.initialized = true;

            if (!showFpWeapons) {
                this._setHandsVisible(false);
                this._setLobby3dActive(true, this._activeWeaponId);
            } else {
                this._setLobby3dActive(false);
            }

            if (opts.autoStartLoop !== false) {
                this.startLoop();
            }

            if (opts.autoStartMatch) {
                this.startCombat();
            }

            return this;
        }

        _bindEvents() {
            this._clearEventSubscriptions();
            if (!EventBus || !Events) return;

            const fireEvents = [
                Events.WEAPON_FIRE,
                Events.WEAPON_SHOOT,
                Events.FIRE_WEAPON,
                Events.BALLISTICS_FIRE,
                Events.SHOT_FIRED,
                Events.ENEMY_FIRE,
                'weapon:fire',
                'weapon:shoot',
                'fire:weapon',
                'enemy:fire'
            ].filter(Boolean);

            for (let i = 0; i < fireEvents.length; i = i + 1) {
                this._unsubscribers.push(
                    EventBus.on(fireEvents[i], (payload) => {
                        const enemyId = payload && (payload.enemyId || payload.soldierId || payload.shooterId || (payload.enemy && payload.enemy.id));
                        if (enemyId && TacticalWarfare.EnemyUpperLowerIK && typeof TacticalWarfare.EnemyUpperLowerIK.triggerEnemyFireKick === 'function') {
                            const kickIntensity = payload && typeof payload.intensity === 'number' ? payload.intensity : undefined;
                            TacticalWarfare.EnemyUpperLowerIK.triggerEnemyFireKick(enemyId, kickIntensity);
                        }
                        if (!enemyId) {
                            const optMod = TacticalWarfare.WeaponOpticsLaser;
                            if (optMod && typeof optMod._triggerFireRecoilPulse === 'function') {
                                const wId = (payload && (payload.weaponId || payload.id)) || this._activeWeaponId;
                                optMod._triggerFireRecoilPulse(wId === 'AX50' ? 1.35 : 0.75);
                            }
                        }
                    })
                );
            }

            // 備援：若 27 尚未初始化而錯過 ENEMY_HIT，確保受擊硬直仍可觸發
            if (Events.ENEMY_HIT) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_HIT, (payload) => {
                        const ikMod = TacticalWarfare.EnemyUpperLowerIK;
                        if (!ikMod || ikMod.initialized) return;
                        const id = payload && (payload.soldierId || payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!id) return;
                        const side = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
                            ? clamp(payload.hitDir.x, -1.0, 1.0)
                            : 0.0;
                        if (typeof ikMod.triggerHitFlinch === 'function') {
                            const dmg = payload && typeof payload.damage === 'number' ? payload.damage : 25.0;
                            ikMod.triggerHitFlinch(id, clamp(dmg / 50.0, 0.2, 1.25), side);
                        } else if (typeof ikMod.triggerEnemyHitFlinch === 'function') {
                            ikMod.triggerEnemyHitFlinch(id, side);
                        }
                    })
                );
            }

            if (Events.GAME_OVER) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_OVER, () => {
                        if (this._isFiringRangeMode()) {
                            this._keepRangePlayerSafe();
                            return;
                        }
                        if (TacticalWarfare.UiKillfeedScore && typeof TacticalWarfare.UiKillfeedScore.showBanner === 'function') {
                            TacticalWarfare.UiKillfeedScore.showBanner('OPERATOR DOWN - MISSION FAILED', 4.0);
                        }
                    })
                );
            }

            if (Events.WEAPON_EQUIP) {
                this._unsubscribers.push(
                    EventBus.on(Events.WEAPON_EQUIP, (payload) => {
                        const wId = payload && (payload.weaponId || payload.id);
                        if (wId) {
                            this._applyActiveWeaponVisibility(wId, { fastDraw: Boolean(payload && payload.fastDraw) });
                        }
                    })
                );
            }

            if (Events.GUNSMITH_ATTACHMENT_CHANGE) {
                this._unsubscribers.push(
                    EventBus.on(Events.GUNSMITH_ATTACHMENT_CHANGE, () => {
                        if (this._getCurrentPhase() === 'lobby') {
                            this._syncLobbyShowcaseAttachments(true);
                        }
                        if (TacticalWarfare.WeaponOpticsLaser && typeof TacticalWarfare.WeaponOpticsLaser.setWeapon === 'function') {
                            TacticalWarfare.WeaponOpticsLaser.setWeapon(this._activeWeaponId);
                        }
                    })
                );
            }

            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(
                    EventBus.on(Events.STATE_CHANGED, (payload) => {
                        if (!payload || typeof payload.path !== 'string') return;
                        if (payload.path.indexOf('gunsmith.') === 0) {
                            if (this._getCurrentPhase() === 'lobby') {
                                this._syncLobbyShowcaseAttachments(true);
                            }
                            if (TacticalWarfare.WeaponOpticsLaser && typeof TacticalWarfare.WeaponOpticsLaser.setWeapon === 'function') {
                                TacticalWarfare.WeaponOpticsLaser.setWeapon(this._activeWeaponId);
                            }
                        } else if (payload.path === 'weapon.currentId' || payload.path === 'weapons.activeId') {
                            if (payload.value && payload.value !== this._activeWeaponId) {
                                this._applyActiveWeaponVisibility(payload.value);
                            }
                        } else if (payload.path === 'world.mapId' || payload.path === 'match.isFiringRange') {
                            this._syncMapForCurrentState(true);
                            if (this._isFiringRangeMode()) {
                                this._keepRangePlayerSafe();
                            }
                        } else if (payload.path === 'phase') {
                            const nextPhase = typeof payload.value === 'string' ? payload.value.toLowerCase() : '';
                            if (nextPhase === 'combat') {
                                this._setLobby3dActive(false);
                            } else if (nextPhase === 'lobby') {
                                this._setLobby3dActive(true, this._getSelectedWeaponId('M4A1'));
                            }
                        }
                    })
                );
            }

            const inputActionEvt = Events.INPUT_ACTION || 'input:action';
            this._unsubscribers.push(
                EventBus.on(inputActionEvt, (payload) => {
                    if (!payload) return;
                    if (payload.action === 'grenade' && payload.value) {
                        this._throwGrenade();
                    }
                })
            );
        }

        _throwGrenade() {
            if (this.paused || this._grenadeCooldown > 0) return;
            const THREE = global.THREE;
            const resolvedView = this._resolveSceneAndCamera();
            const scene = resolvedView.scene;
            const camera = resolvedView.camera;

            if (!THREE || !scene) return;
            if (!this._grenadeGroup) {
                this._grenadeGroup = new THREE.Group();
                this._grenadeGroup.name = 'ThrownGrenadesGroup';
                scene.add(this._grenadeGroup);
            }

            const origin = new THREE.Vector3();
            const forward = new THREE.Vector3(0, 0, -1);

            if (camera) {
                camera.updateMatrixWorld(true);
                camera.getWorldPosition(origin);
                camera.getWorldDirection(forward);
            } else if (TacticalWarfare.PlayerMovement && TacticalWarfare.PlayerMovement.position) {
                const p = TacticalWarfare.PlayerMovement.position;
                origin.set(p.x || 0, (p.y || 0) + 1.5, p.z || 0);
            } else {
                origin.set(0, 1.5, 0);
            }

            forward.normalize();
            const spawnPos = origin.clone().addScaledVector(forward, 0.75);
            const velocity = forward.clone().multiplyScalar(16.5);
            velocity.y += 4.2;

            const geo = new THREE.SphereGeometry(0.085, 10, 10);
            const mat = new THREE.MeshStandardMaterial({
                color: 0x3b4d2b,
                roughness: 0.45,
                metalness: 0.55
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.copy(spawnPos);
            mesh.castShadow = true;
            this._grenadeGroup.add(mesh);

            this._grenadeCooldown = 1.2;
            this._activeGrenades.push({
                mesh: mesh,
                geo: geo,
                mat: mat,
                pos: spawnPos,
                vel: velocity,
                fuse: 1.8,
                bounceNotified: false
            });
        }

        _updateGrenades(dt) {
            if (this._grenadeCooldown > 0) {
                this._grenadeCooldown = Math.max(0, this._grenadeCooldown - dt);
            }
            if (!this._activeGrenades.length) return;

            const groundMod = TacticalWarfare.MapTerrainGround;
            const aiMod = TacticalWarfare.EnemyTacticalAI;
            const remaining = [];

            for (let i = 0; i < this._activeGrenades.length; i = i + 1) {
                const g = this._activeGrenades[i];
                g.fuse -= dt;
                g.vel.y -= 18.5 * dt;
                g.pos.x += g.vel.x * dt;
                g.pos.y += g.vel.y * dt;
                g.pos.z += g.vel.z * dt;

                const groundY = groundMod && typeof groundMod.getHeightAt === 'function'
                    ? groundMod.getHeightAt(g.pos.x, g.pos.z)
                    : 0;
                const floorY = (typeof groundY === 'number' ? groundY : 0) + 0.085;

                if (g.pos.y <= floorY) {
                    g.pos.y = floorY;
                    g.vel.y = Math.abs(g.vel.y) * 0.35;
                    g.vel.x *= 0.68;
                    g.vel.z *= 0.68;

                    // 手榴彈落地彈跳時通知 30 號戰術 AI 威脅區，觸發敵軍高喊警告並執行緊急翻滾轉移
                    if (!g.bounceNotified && aiMod && typeof aiMod.notifyGrenadeThreat === 'function') {
                        g.bounceNotified = true;
                        aiMod.notifyGrenadeThreat(
                            { x: g.pos.x, y: g.pos.y, z: g.pos.z },
                            7.5,
                            Math.max(0.25, g.fuse),
                            'frag',
                            'player'
                        );
                    }
                }

                if (g.mesh) {
                    g.mesh.position.copy(g.pos);
                    g.mesh.rotation.x += 8 * dt;
                    g.mesh.rotation.z += 6 * dt;
                }

                if (g.fuse <= 0) {
                    this._detonateGrenade(g.pos);
                    if (this._grenadeGroup && g.mesh) {
                        this._grenadeGroup.remove(g.mesh);
                    }
                    if (g.geo && typeof g.geo.dispose === 'function') g.geo.dispose();
                    if (g.mat && typeof g.mat.dispose === 'function') g.mat.dispose();
                } else {
                    remaining.push(g);
                }
            }

            this._activeGrenades = remaining;
        }

        _detonateGrenade(pos) {
            const blastRadius = 7.5;
            const maxDamage = 140;

            if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.spawnExplosion === 'function') {
                TacticalWarfare.VfxParticleEngine.spawnExplosion(pos, blastRadius);
            } else if (EventBus && Events.EXPLOSION) {
                EventBus.emit(Events.EXPLOSION, { position: pos, radius: blastRadius });
            }

            if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.triggerActionShake === 'function') {
                TacticalWarfare.CameraRigShake.triggerActionShake('explosion', 0.85);
            } else if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.addShake === 'function') {
                TacticalWarfare.CameraRigShake.addShake(0.45);
            }

            if (this._isFiringRangeMode()) return;

            if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.notifySound === 'function') {
                TacticalWarfare.EnemyTacticalAI.notifySound(
                    { x: pos.x, y: pos.y || 0, z: pos.z },
                    56.0,
                    'explosion',
                    { weaponId: 'GRENADE' }
                );
            }

            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            if (meshMgr && typeof meshMgr.getAllSoldiers === 'function') {
                const soldiers = meshMgr.getAllSoldiers();
                for (let i = 0; i < soldiers.length; i = i + 1) {
                    const s = soldiers[i];
                    if (!s || !s.alive || !s.position) continue;
                    const dx = s.position.x - pos.x;
                    const dy = (s.position.y + 0.85) - pos.y;
                    const dz = s.position.z - pos.z;
                    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                    if (dist <= blastRadius) {
                        const falloff = Math.max(0.15, 1 - dist / blastRadius);
                        const dmg = Math.round(maxDamage * falloff);
                        const safeDist = Math.max(dist, 0.001);
                        if (EventBus && Events.ENEMY_HIT) {
                            EventBus.emit(Events.ENEMY_HIT, {
                                enemy: s,
                                enemyId: s.id,
                                soldierId: s.id,
                                damage: dmg,
                                isHeadshot: false,
                                hitDir: { x: dx / safeDist, y: dy / safeDist, z: dz / safeDist },
                                point: { x: s.position.x, y: s.position.y + 0.85, z: s.position.z },
                                distance: dist,
                                weaponId: 'GRENADE'
                            });
                        }
                    }
                }
            }

            const expMod = TacticalWarfare.MapExplosivesPickups || TacticalWarfare.MapPropsCovers;
            if (expMod && typeof expMod.damageBarrel === 'function') {
                let list = null;
                if (typeof expMod.getBarrels === 'function') list = expMod.getBarrels();
                else if (Array.isArray(expMod.barrels)) list = expMod.barrels;
                if (Array.isArray(list)) {
                    for (let i = 0; i < list.length; i = i + 1) {
                        const b = list[i];
                        if (!b || b.exploded || b.destroyed) continue;
                        const bPos = b.position || (b.mesh && b.mesh.position);
                        if (!bPos) continue;
                        const dx = bPos.x - pos.x;
                        const dy = bPos.y - pos.y;
                        const dz = bPos.z - pos.z;
                        if (Math.sqrt(dx * dx + dy * dy + dz * dz) <= blastRadius) {
                            expMod.damageBarrel(b, maxDamage);
                        }
                    }
                }
            }
        }

        _clearGrenades() {
            for (let i = 0; i < this._activeGrenades.length; i = i + 1) {
                const g = this._activeGrenades[i];
                if (this._grenadeGroup && g.mesh) {
                    this._grenadeGroup.remove(g.mesh);
                }
                if (g.geo && typeof g.geo.dispose === 'function') g.geo.dispose();
                if (g.mat && typeof g.mat.dispose === 'function') g.mat.dispose();
            }
            this._activeGrenades = [];
            this._grenadeCooldown = 0;
        }

        startCombat(waveNumber, opts) {
            const cfg = opts || {};
            const isFiringRange = Boolean(cfg.isFiringRange);
            const mapId = cfg.mapId
                || (isFiringRange ? 'firing_range' : (GameState && typeof GameState.get === 'function' ? GameState.get('world.mapId', 'warzone_ruined_street') : 'warzone_ruined_street'));

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('world', { mapId: mapId }, true);
                GameState.patch('match', { isFiringRange: isFiringRange }, true);
            }

            this._syncMapForCurrentState(true);
            this._setGamePhase('combat');
            this._setLobby3dActive(false);
            this.paused = false;
            this._clearGrenades();

            if (TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil._resetRuntimeFlags === 'function') {
                TacticalWarfare.BallisticsRecoil._resetRuntimeFlags();
            }

            const inputCtrl = this._getInputController();
            if (inputCtrl) {
                if (typeof inputCtrl.setEnabled === 'function') {
                    inputCtrl.setEnabled(true);
                } else {
                    inputCtrl.enabled = true;
                }
                if (typeof inputCtrl.setTouchUIVisible === 'function') {
                    inputCtrl.setTouchUIVisible(true);
                }
            }

            const resolvedView = this._resolveSceneAndCamera();
            this._ensureHandsController(resolvedView.scene, resolvedView.camera, resolvedView.weaponCamera);
            this._setHandsVisible(true);

            const activeId = (TacticalWarfare.BallisticsRecoil && TacticalWarfare.BallisticsRecoil.activeWeaponId)
                || this._getSelectedWeaponId('M4A1');
            this._applyActiveWeaponVisibility(activeId);

            if (TacticalWarfare.PlayerMovement && typeof TacticalWarfare.PlayerMovement.resetToSpawn === 'function') {
                TacticalWarfare.PlayerMovement.resetToSpawn();
            }

            if (TacticalWarfare.EnemySoldierMesh && typeof TacticalWarfare.EnemySoldierMesh.init === 'function' && !TacticalWarfare.EnemySoldierMesh.initialized) {
                TacticalWarfare.EnemySoldierMesh.init({ scene: resolvedView.scene });
            }

            if (TacticalWarfare.EnemyUpperLowerIK && typeof TacticalWarfare.EnemyUpperLowerIK.init === 'function') {
                TacticalWarfare.EnemyUpperLowerIK.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh
                });
            }

            if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.init === 'function') {
                TacticalWarfare.EnemyTacticalAI.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh,
                    locomotion: TacticalWarfare.EnemyWarzoneLocomotion,
                    upperLowerIK: TacticalWarfare.EnemyUpperLowerIK,
                    physics: TacticalWarfare.PhysicsCollision
                });
            }

            if (isFiringRange) {
                this._keepRangePlayerSafe();
                clearSoldierManager(TacticalWarfare.EnemySoldierMesh);
                clearEnemyIKStates();
                this._legBaselineBySoldier.clear();
                if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.clearAgents === 'function') {
                    TacticalWarfare.EnemyTacticalAI.clearAgents();
                }
            } else if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.startMatch === 'function') {
                clearEnemyIKStates();
                this._legBaselineBySoldier.clear();
                TacticalWarfare.GameModeManager.startMatch(waveNumber || 1);
            }

            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.setVisible === 'function') {
                TacticalWarfare.UiCombatHud.setVisible(true);
            }

            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.applyElementLayouts === 'function') {
                TacticalWarfare.UiHudCustomizer.applyElementLayouts();
            }
        }

        returnToLobby() {
            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.setUiEditMode === 'function') {
                TacticalWarfare.UiCombatHud.setUiEditMode(false);
            } else if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.setEditMode === 'function') {
                TacticalWarfare.UiHudCustomizer.setEditMode(false);
            }

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('match', { isFiringRange: false }, true);
                GameState.patch('weapons', { isAiming: false, isReloading: false, reloadProgress: 0 }, true);
                GameState.patch('weapon', { isReloading: false, reloadProgress: 0 }, true);
            }
            this._isAiming = false;
            this._setGamePhase('lobby');
            this._clearGrenades();
            this._setHandsVisible(false);

            clearSoldierManager(TacticalWarfare.EnemySoldierMesh);
            clearEnemyIKStates();
            this._legBaselineBySoldier.clear();
            if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.clearAgents === 'function') {
                TacticalWarfare.EnemyTacticalAI.clearAgents();
            }

            const entries = this._getWeaponEntries();
            for (let i = 0; i < entries.length; i = i + 1) {
                const entry = entries[i];
                if (typeof entry.mod.setAiming === 'function') {
                    entry.mod.setAiming(false);
                }
                if (typeof entry.mod.setVisible === 'function') {
                    entry.mod.setVisible(false);
                }
            }

            if (TacticalWarfare.WeaponOpticsLaser) {
                if (typeof TacticalWarfare.WeaponOpticsLaser.setAiming === 'function') {
                    TacticalWarfare.WeaponOpticsLaser.setAiming(false);
                }
                if (typeof TacticalWarfare.WeaponOpticsLaser.setWeapon === 'function') {
                    TacticalWarfare.WeaponOpticsLaser.setWeapon(this._activeWeaponId);
                }
                if (TacticalWarfare.WeaponOpticsLaser._scopeOverlayEl) {
                    TacticalWarfare.WeaponOpticsLaser._scopeOverlayEl.style.display = 'none';
                }
            }

            const resolvedView = this._resolveSceneAndCamera();
            if (resolvedView.camera && typeof resolvedView.camera.fov === 'number' && this._baseFov !== null) {
                resolvedView.camera.fov = this._baseFov;
                if (typeof resolvedView.camera.updateProjectionMatrix === 'function') {
                    resolvedView.camera.updateProjectionMatrix();
                }
            }

            const inputCtrl = this._getInputController();
            if (inputCtrl) {
                if (typeof inputCtrl.clearAdsToggle === 'function') {
                    inputCtrl.clearAdsToggle();
                }
                if (typeof inputCtrl.setEnabled === 'function') {
                    inputCtrl.setEnabled(false);
                } else {
                    inputCtrl.enabled = false;
                }
                if (typeof inputCtrl.setTouchUIVisible === 'function') {
                    inputCtrl.setTouchUIVisible(false);
                }
            }

            if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.resetMatch === 'function') {
                TacticalWarfare.GameModeManager.resetMatch('lobby', true);
            }
            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.setVisible === 'function') {
                TacticalWarfare.UiCombatHud.setVisible(false);
            }
            this._setLobby3dActive(true, this._getSelectedWeaponId('M4A1'));
        }

        startLoop() {
            if (this.running) return;
            this.running = true;
            this.paused = false;
            this._lastTimeMs = typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
                ? global.performance.now()
                : Date.now();

            const tick = (nowMs) => {
                if (!this.running) return;
                this._rafId = global.requestAnimationFrame(tick);

                try {
                    const currentMs = typeof nowMs === 'number' && !Number.isNaN(nowMs)
                        ? nowMs
                        : (typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
                            ? global.performance.now()
                            : Date.now());
                    const rawDt = (currentMs - this._lastTimeMs) * 0.001;
                    this._lastTimeMs = currentMs;
                    const dt = clamp(rawDt > 0 ? rawDt : 0.016, 0.0001, 0.1);

                    if (!this.paused) {
                        this.step(dt);
                    }
                } catch (err) {
                    if (global.console && typeof global.console.error === 'function') {
                        global.console.error('[MainBootstrap] loop error:', err);
                    }
                }
            };

            this._rafId = global.requestAnimationFrame(tick);
        }

        stopLoop() {
            this.running = false;
            if (this._rafId !== null && typeof global.cancelAnimationFrame === 'function') {
                global.cancelAnimationFrame(this._rafId);
            }
            this._rafId = null;
        }

        setPaused(paused) {
            this.paused = Boolean(paused);
        }

        step(deltaTime) {
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const phase = this._getCurrentPhase();
            const isFiringRange = this._isFiringRangeMode();

            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.applyElementLayouts === 'function') {
                TacticalWarfare.UiHudCustomizer.applyElementLayouts();
            }

            const isLobbyActive = phase === 'lobby' &&
                !isFiringRange &&
                TacticalWarfare.UiLobby3d &&
                typeof TacticalWarfare.UiLobby3d.isActive === 'function' &&
                TacticalWarfare.UiLobby3d.isActive();

            if (isLobbyActive) {
                this._setHandsVisible(false);
                const selectedId = this._getSelectedWeaponId('M4A1');
                if (selectedId !== this._activeWeaponId) {
                    this._activeWeaponId = selectedId;
                    if (typeof TacticalWarfare.UiLobby3d.setShowcaseWeapon === 'function') {
                        TacticalWarfare.UiLobby3d.setShowcaseWeapon(selectedId);
                    }
                }
                this._syncLobbyShowcaseAttachments(false);
                TacticalWarfare.UiLobby3d.update(dt);
            } else {
                this._setLobby3dActive(false);
                this._syncMapForCurrentState(false);
                const inputCtrl = this._getInputController();

                if (phase === 'combat' && inputCtrl && typeof inputCtrl.consumeActionPress === 'function' && inputCtrl.consumeActionPress('grenade')) {
                    this._throwGrenade();
                }

                if (isFiringRange) {
                    this._keepRangePlayerSafe();
                } else {
                    this._checkWarzoneQuickSwitchToX16();
                }

                let isAiming = Boolean(GameState && typeof GameState.get === 'function' && GameState.get('weapons.isAiming', false));
                if (inputCtrl && typeof inputCtrl.isActionActive === 'function') {
                    isAiming = Boolean(inputCtrl.isActionActive('ads'));
                } else if (inputCtrl && inputCtrl.actions && typeof inputCtrl.actions.ads === 'boolean') {
                    isAiming = inputCtrl.actions.ads;
                }
                this._isAiming = isAiming;

                if (GameState && typeof GameState.patch === 'function') {
                    GameState.patch('weapons', { isAiming: isAiming }, true);
                }

                const currentWeaponId = (TacticalWarfare.BallisticsRecoil && TacticalWarfare.BallisticsRecoil.activeWeaponId)
                    || this._getSelectedWeaponId(this._activeWeaponId || 'M4A1');
                if (currentWeaponId !== this._activeWeaponId) {
                    this._applyActiveWeaponVisibility(currentWeaponId);
                }

                const moveRes = TacticalWarfare.PlayerMovement && typeof TacticalWarfare.PlayerMovement.update === 'function'
                    ? TacticalWarfare.PlayerMovement.update(dt)
                    : null;

                if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.syncMovementActionShakes === 'function') {
                    TacticalWarfare.CameraRigShake.syncMovementActionShakes(moveRes);
                }

                const opticsMod = TacticalWarfare.WeaponOpticsLaser || null;
                const opticsHandlesFov = Boolean(opticsMod && opticsMod.initialized && typeof opticsMod.update === 'function');
                const sniperScopeZoomActive = isSniperScopeActive(opticsMod, currentWeaponId, isAiming);

                const resolvedView = this._resolveSceneAndCamera();
                const camera = resolvedView.camera;
                if (camera && typeof camera.fov === 'number' && !opticsHandlesFov && !sniperScopeZoomActive) {
                    if (this._baseFov === null) {
                        this._baseFov = camera.fov;
                    }
                    const targetFov = isAiming ? this._baseFov * 0.72 : this._baseFov;
                    const nextFov = lerp(camera.fov, targetFov, 1 - Math.exp(-16 * dt));
                    if (Math.abs(nextFov - camera.fov) > 0.01) {
                        camera.fov = nextFov;
                        if (typeof camera.updateProjectionMatrix === 'function') {
                            camera.updateProjectionMatrix();
                        }
                    }
                }

                if (TacticalWarfare.FpReloadInspect && typeof TacticalWarfare.FpReloadInspect.update === 'function') {
                    TacticalWarfare.FpReloadInspect.update(dt);
                }

                const inspectReloading = Boolean(
                    TacticalWarfare.FpReloadInspect &&
                    (TacticalWarfare.FpReloadInspect.isReloading || TacticalWarfare.FpReloadInspect.active)
                );
                const stateReloading = Boolean(
                    GameState && typeof GameState.get === 'function' && (GameState.get('weapons.isReloading', false) || GameState.get('isReloading', false))
                );
                const isReloading = Boolean(inspectReloading || stateReloading);

                if (GameState && typeof GameState.patch === 'function') {
                    const patchObj = { isReloading: isReloading };
                    if (inspectReloading && typeof TacticalWarfare.FpReloadInspect.progress === 'number') {
                        patchObj.reloadProgress = clamp(TacticalWarfare.FpReloadInspect.progress, 0, 1);
                    } else if (!isReloading) {
                        patchObj.reloadProgress = 0;
                    }
                    GameState.patch('weapons', patchObj, true);
                }

                const rawSprint = Boolean(
                    (inputCtrl && typeof inputCtrl.isActionActive === 'function' && inputCtrl.isActionActive('sprint')) ||
                    (moveRes && moveRes.isSprinting)
                );

                const bobArg = moveRes && moveRes.bobOffset ? moveRes.bobOffset : null;
                const syncedMove = this._syncPlayerMovementState(moveRes, rawSprint, bobArg, dt);

                if (TacticalWarfare.WeaponController && typeof TacticalWarfare.WeaponController.update === 'function') {
                    TacticalWarfare.WeaponController.update(dt, moveRes);
                }

                const weaponEntries = this._getWeaponEntries();
                for (let i = 0; i < weaponEntries.length; i = i + 1) {
                    const entry = weaponEntries[i];
                    if (typeof entry.mod.setAiming === 'function') {
                        entry.mod.setAiming(isAiming);
                    }
                    if (typeof entry.mod.setSprinting === 'function') {
                        entry.mod.setSprinting(syncedMove.isSprinting);
                    }
                    if (typeof entry.mod.setReloading === 'function') {
                        entry.mod.setReloading(isReloading);
                    }
                    if (entry.id === currentWeaponId && typeof entry.mod.update === 'function') {
                        entry.mod.update(dt, bobArg);
                        if (entry.mod.rootGroup && typeof entry.mod.rootGroup.updateMatrixWorld === 'function') {
                            entry.mod.rootGroup.updateMatrixWorld(true);
                        }
                    }
                }

                if (TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil.update === 'function') {
                    const isMoving = Boolean(syncedMove.speedRatio > 0.08);
                    TacticalWarfare.BallisticsRecoil.update(dt, isAiming, isMoving);
                }

                if (opticsMod && typeof opticsMod.update === 'function') {
                    const eyePos = (moveRes && moveRes.eyePosition)
                        || (camera && camera.position)
                        || { x: 0, y: 1.68, z: 0 };
                    let viewDir = { x: 0, y: 0, z: -1 };
                    if (camera && typeof camera.getWorldDirection === 'function' && global.THREE) {
                        const tmpDir = new global.THREE.Vector3();
                        camera.getWorldDirection(tmpDir);
                        viewDir = { x: tmpDir.x, y: tmpDir.y, z: tmpDir.z };
                    }
                    if (typeof opticsMod.setWeapon === 'function' && opticsMod.activeWeaponId !== currentWeaponId) {
                        opticsMod.setWeapon(currentWeaponId);
                    }
                    if (typeof opticsMod.setAiming === 'function') {
                        opticsMod.setAiming(isAiming);
                    }
                    opticsMod.update(dt, eyePos, viewDir);
                }

                const handsCtrl = this._ensureHandsController(resolvedView.scene, camera, resolvedView.weaponCamera);
                if (handsCtrl) {
                    this._setHandsVisible(true);
                    if (typeof handsCtrl.setActiveWeapon === 'function') {
                        handsCtrl.setActiveWeapon(currentWeaponId);
                    }
                    const handsCtx = {
                        parentGroup: resolvedView.weaponCamera || camera || resolvedView.scene,
                        weaponCamera: resolvedView.weaponCamera,
                        bobOffset: bobArg,
                        speedRatio: syncedMove.speedRatio,
                        spearThrust: syncedMove.spearThrust,
                        isAiming: isAiming,
                        isSprinting: syncedMove.isSprinting,
                        isCrouching: syncedMove.isCrouching,
                        isProne: syncedMove.isProne,
                        isSliding: syncedMove.isSliding,
                        isDiving: syncedMove.isDiving,
                        isReloading: isReloading,
                        weaponId: currentWeaponId
                    };
                    if (typeof handsCtrl.update === 'function') {
                        handsCtrl.update(dt, handsCtx);
                    } else if (typeof TacticalWarfare.updateTacticalHandsController === 'function') {
                        TacticalWarfare.updateTacticalHandsController(dt, handsCtx, camera);
                    }
                }

                this._updateGrenades(dt);

                const playerAlive = GameState && typeof GameState.get === 'function'
                    ? !Boolean(GameState.get('player.isDead', false)) && Boolean(GameState.get('player.alive', true))
                    : true;

                const playerFiring = Boolean(
                    (inputCtrl && typeof inputCtrl.isActionActive === 'function' && inputCtrl.isActionActive('fire')) ||
                    (GameState && typeof GameState.get === 'function' && GameState.get('weapons.isFiring', false))
                );

                const atmoMod = TacticalWarfare.AtmosphereLighting;
                const envLightLevel = (atmoMod && typeof atmoMod.getPlayerLightLevel === 'function' && moveRes && moveRes.position)
                    ? atmoMod.getPlayerLightLevel(moveRes.position)
                    : (GameState && typeof GameState.get === 'function' ? GameState.get('player.lightLevel', 1.0) : 1.0);

                const playerCtx = {
                    position: moveRes ? moveRes.position : { x: 0, y: 0, z: 10 },
                    eyePosition: moveRes ? moveRes.eyePosition : { x: 0, y: 1.68, z: 10 },
                    velocity: moveRes && moveRes.velocity ? moveRes.velocity : null,
                    isCrouching: syncedMove.isCrouching,
                    isProne: syncedMove.isProne,
                    isSprinting: syncedMove.isSprinting,
                    isSliding: syncedMove.isSliding,
                    isDiving: syncedMove.isDiving,
                    isFiring: playerFiring,
                    lightLevel: typeof envLightLevel === 'number' ? envLightLevel : 1.0,
                    alive: playerAlive
                };

                if (!isFiringRange) {
                    this._updateEnemySimulation(dt, playerCtx, moveRes);

                    if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.update === 'function') {
                        TacticalWarfare.GameModeManager.update(dt);
                    }
                }

                if (TacticalWarfare.AudioFoleyEnv && typeof TacticalWarfare.AudioFoleyEnv.update === 'function') {
                    TacticalWarfare.AudioFoleyEnv.update(dt, moveRes);
                }

                if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.update === 'function') {
                    TacticalWarfare.CameraRigShake.update(dt);
                }
            }

            if (TacticalWarfare.RagdollPhysics && typeof TacticalWarfare.RagdollPhysics.update === 'function') {
                TacticalWarfare.RagdollPhysics.update(dt);
            }

            if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.update === 'function') {
                TacticalWarfare.VfxParticleEngine.update(dt);
            }

            if (TacticalWarfare.MapPropsCovers && typeof TacticalWarfare.MapPropsCovers.update === 'function') {
                TacticalWarfare.MapPropsCovers.update(dt);
            }

            if (TacticalWarfare.MapExplosivesPickups && typeof TacticalWarfare.MapExplosivesPickups.update === 'function') {
                const pPos = TacticalWarfare.PlayerMovement && TacticalWarfare.PlayerMovement.position
                    ? TacticalWarfare.PlayerMovement.position
                    : null;
                TacticalWarfare.MapExplosivesPickups.update(dt, pPos);
            }

            if (TacticalWarfare.AtmosphereLighting && typeof TacticalWarfare.AtmosphereLighting.update === 'function') {
                TacticalWarfare.AtmosphereLighting.update(dt);
            }

            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.update === 'function') {
                TacticalWarfare.UiCombatHud.update(dt);
            }

            if (TacticalWarfare.UiKillfeedScore && typeof TacticalWarfare.UiKillfeedScore.update === 'function') {
                TacticalWarfare.UiKillfeedScore.update(dt);
            }

            if (TacticalWarfare.RendererCore && typeof TacticalWarfare.RendererCore.render === 'function') {
                TacticalWarfare.RendererCore.render();
            }
        }

        dispose() {
            this.stopLoop();
            this._clearGrenades();
            if (typeof TacticalWarfare.disposeTacticalHandsController === 'function') {
                TacticalWarfare.disposeTacticalHandsController();
            }
            this._clearEventSubscriptions();
            this.initialized = false;
        }
    }

    const mainBootstrapInstance = new MainBootstrap();

    const moduleExport = {
        MainBootstrapClass: MainBootstrap,
        instance: mainBootstrapInstance
    };

    TacticalWarfare.MainBootstrap = mainBootstrapInstance;
    TacticalWarfare.registerModule('37_main_bootstrap', moduleExport);
})(window);
