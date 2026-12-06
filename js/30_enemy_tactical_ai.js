(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('30_enemy_tactical_ai.js must load after 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const DEG2RAD = Math.PI / 180.0;

    // =========================================================================
    // 現代戰爭寫實戰術 AI 參數配置（與 27_enemy_upper_lower_ik v23 步態閾值完全對齊）
    // =========================================================================
    const TACTICAL_AI_CONFIG = Object.freeze({
        defaultHp: 100,

        // 嚴格限制最大可視距離為 40 公尺（核心視野 vs 餘光視野）
        maxVisionRange: 40.0,
        detectionRange: 40.0,
        firingRange: 40.0,
        closeCombatDist: 10.5,
        mediumCombatDist: 23.5,
        coreFovHalfAngleRad: 26.0 * DEG2RAD,
        peripheralFovHalfAngleRad: 68.0 * DEG2RAD,
        alertedFovHalfAngleRad: 112.0 * DEG2RAD,
        closePresenceRadius: 2.2,

        // 光影、姿態與聲學感知修正（聲學上限同樣鎖在 40m 以內）
        crouchVisibilityMult: 0.72,
        shadowVisibilityMult: 0.68,
        sprintVisibilityMult: 1.25,
        gunshotAudioRange: 38.0,
        suppressedAudioRange: 14.0,
        explosionAudioRange: 40.0,
        footstepAudioRange: 9.5,

        // 戰場記憶（LKP）與小隊無線電報點延遲
        memoryDuration: 10.5,
        searchSweepDuration: 5.5,
        squadCalloutDelayMin: 0.24,
        squadCalloutDelayMax: 0.48,
        radioGlobalCooldown: 1.45,

        // 擬真反應與武器射擊節奏
        reactionDelayMin: 0.20,
        reactionDelayMax: 0.44,
        peripheralReactionBonus: 0.18,
        repeekReactionMin: 0.12,
        repeekReactionMax: 0.24,
        magazineSize: 30,
        reloadDuration: 2.15,
        shotIntervalBase: 0.12,
        shotIntervalJitter: 0.05,
        burstCooldownClose: 0.54,
        burstCooldownMid: 0.85,
        burstCooldownFar: 1.22,
        suppressDurationMax: 3.0,

        // 傷害與命中率模型（平衡真實壓迫感與公平對槍）
        baseDamageClose: 14,
        baseDamageMid: 10,
        baseDamageFar: 6,
        hitChanceBase: 0.41,
        hitChanceCloseBonus: 0.16,
        hitChanceFarPenalty: 0.18,
        hitChanceCrouchBonus: 0.07,
        hitChanceStandStillBonus: 0.07,
        hitChanceMovePenalty: 0.11,
        hitChanceBlindFireMult: 0.24,
        hitChanceFlinchPenalty: 0.20,
        hitChanceAdsPenalty: 0.11,
        hitChanceSlidePenalty: 0.24,
        hitChancePlayerMovePenalty: 0.06,

        // 真人移動速度分層（嚴格對應 27 v23 走路 <=2.25 / 橫移 ~2.45 / 跑步 >=3.25）
        patrolSpeed: 1.62,
        crouchShuffleSpeed: 1.75,
        tacticalWalkSpeed: 2.08,
        investigateSpeed: 2.15,
        strafeShuffleSpeed: 2.48,
        advanceSpeed: 3.32,
        retreatSpeed: 3.55,
        flankSprintSpeed: 3.92,
        evadeRollSpeed: 4.85,

        // 動態掩體空間評估
        coverRefreshInterval: 2.0,
        coverSearchMinDist: 1.6,
        coverSearchMaxDist: 19.0,
        coverStandOff: 0.92,
        coverPeekOutOffset: 1.15,

        // 小隊戰術投擲物（手榴彈 / 閃光彈）
        squadThrowableCooldown: 13.5,
        throwableMinDist: 7.5,
        throwableMaxDist: 25.0,
        fragBlastRadius: 7.2,
        fragMaxDamage: 115,
        flashBlastRadius: 11.5
    });

    // =========================================================================
    // 四種受訓特戰人員戰術人格配置
    // =========================================================================
    const PERSONALITIES = Object.freeze({
        aggressor: Object.freeze({
            preferredDistMin: 6.5,
            preferredDistMax: 13.5,
            coverAffinity: 0.38,
            flankAffinity: 0.58,
            holdAffinity: 0.20,
            strafeAggression: 0.80,
            crouchPeekChance: 0.28,
            throwAffinity: 0.65
        }),
        tactician: Object.freeze({
            preferredDistMin: 11.0,
            preferredDistMax: 20.5,
            coverAffinity: 0.76,
            flankAffinity: 0.44,
            holdAffinity: 0.48,
            strafeAggression: 0.56,
            crouchPeekChance: 0.54,
            throwAffinity: 0.75
        }),
        flanker: Object.freeze({
            preferredDistMin: 8.0,
            preferredDistMax: 16.0,
            coverAffinity: 0.50,
            flankAffinity: 0.88,
            holdAffinity: 0.22,
            strafeAggression: 0.68,
            crouchPeekChance: 0.34,
            throwAffinity: 0.55
        }),
        anchor: Object.freeze({
            preferredDistMin: 16.0,
            preferredDistMax: 28.0,
            coverAffinity: 0.86,
            flankAffinity: 0.16,
            holdAffinity: 0.78,
            strafeAggression: 0.34,
            crouchPeekChance: 0.70,
            throwAffinity: 0.45
        })
    });

    const PERSONALITY_ORDER = ['tactician', 'flanker', 'aggressor', 'anchor'];

    // 無線電戰術語音代碼與對應肢體手勢
    const RADIO_CALLOUTS = Object.freeze({
        CONTACT: { code: 'CONTACT', text: '發現目標！正面接敵！', gesture: 'point_target' },
        SUPPRESSING: { code: 'SUPPRESSING', text: '火力壓制中，掩護隊友推進！', gesture: 'suppress_wave' },
        FLANKING: { code: 'FLANKING', text: '正在從側翼迂迴包抄！', gesture: 'flank_sweep' },
        FRAG_OUT: { code: 'FRAG_OUT', text: '破片手榴彈投出！注意隱蔽！', gesture: 'throw_grenade' },
        FLASH_OUT: { code: 'FLASH_OUT', text: '震撼閃光彈！準備突入！', gesture: 'throw_grenade' },
        TAKING_FIRE: { code: 'TAKING_FIRE', text: '遭到猛烈壓制！尋找掩體！', gesture: 'duck_cover' },
        RELOADING: { code: 'RELOADING', text: '更換彈匣，請求火力掩護！', gesture: 'fist_hold' },
        SEARCHING: { code: 'SEARCHING', text: '目標脫離視線，推進搜索最後位置！', gesture: 'advance_push' },
        MAN_DOWN: { code: 'MAN_DOWN', text: '有隊友陣亡！提高警戒！', gesture: 'regroup_alert' }
    });

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function randRange(minVal, maxVal) {
        return minVal + Math.random() * (maxVal - minVal);
    }

    function normalizeAngleRad(angle) {
        let a = angle;
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
    }

    function horizontalDistSq(a, b) {
        if (!a || !b) return Infinity;
        const dx = (a.x || 0) - (b.x || 0);
        const dz = (a.z || 0) - (b.z || 0);
        return dx * dx + dz * dz;
    }

    function pointInsideBox2D(x, z, box, margin) {
        const m = margin || 0;
        return x >= (box.minX - m) && x <= (box.maxX + m) && z >= (box.minZ - m) && z <= (box.maxZ + m);
    }

    function segmentIntersectsBox2D(ax, az, bx, bz, box) {
        const dx = bx - ax;
        const dz = bz - az;
        let tMin = 0.0;
        let tMax = 1.0;

        if (Math.abs(dx) < 1e-6) {
            if (ax < box.minX || ax > box.maxX) return false;
        } else {
            let t1 = (box.minX - ax) / dx;
            let t2 = (box.maxX - ax) / dx;
            if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
            tMin = Math.max(tMin, t1);
            tMax = Math.min(tMax, t2);
            if (tMin > tMax) return false;
        }

        if (Math.abs(dz) < 1e-6) {
            if (az < box.minZ || az > box.maxZ) return false;
        } else {
            let t1 = (box.minZ - az) / dz;
            let t2 = (box.maxZ - az) / dz;
            if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
            tMin = Math.max(tMin, t1);
            tMax = Math.min(tMax, t2);
            if (tMin > tMax) return false;
        }

        return tMax >= 0.0 && tMin <= 1.0;
    }

    class EnemyTacticalAI {
        constructor() {
            this.initialized = false;
            this.soldierManager = null;
            this.locomotion = null;
            this.upperLowerIK = null;
            this.physics = null;

            this._agents = new Map();
            this._unsubscribers = [];

            // 小隊共享戰術情報（帶無線電報點延遲）
            this._squadLastKnownPos = null;
            this._squadLastKnownVel = { x: 0, z: 0 };
            this._squadMemoryTimer = 0;
            this._squadCalloutPending = null;
            this._lastPlayerPos = null;
            this._playerEstVel = { x: 0, z: 0 };

            // 小隊協同作戰控制器（火力壓制組 / 包抄組 / 投擲物 / 無線電）
            this._squadThrowableCooldown = 4.5;
            this._radioGlobalCooldown = 0;
            this._lastRadioLog = null;
            this._activeAiThrowables = [];
            this._throwableGroup = null;
            this._incomingDangerZones = [];

            // 場景掩體快取
            this._coverBoxes = [];
            this._coverRefreshTimer = 0;
            this._claimedCoverMap = new Map();
        }

        init(options) {
            const opts = options || {};
            this.soldierManager = opts.soldierManager || TacticalWarfare.EnemySoldierMesh || null;
            this.locomotion = opts.locomotion || TacticalWarfare.EnemyWarzoneLocomotion || null;
            this.upperLowerIK = opts.upperLowerIK || TacticalWarfare.EnemyUpperLowerIK || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;

            this.clearAgents();
            this._refreshCoverCache();

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        initialize(options) {
            return this.init(options);
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

            if (Events.ENEMY_HIT) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_HIT, (payload) => {
                        if (!payload) return;
                        const id = payload.enemyId || (payload.enemy && payload.enemy.id);
                        if (!id) return;
                        const dmg = typeof payload.damage === 'number' ? payload.damage : 25;
                        this.applyDamageToEnemy(id, dmg, payload.point, Boolean(payload.isHeadshot));
                    })
                );
            }

            const explosionEvt = Events.EXPLOSION_TRIGGERED || Events.EXPLOSION;
            if (explosionEvt) {
                this._unsubscribers.push(
                    EventBus.on(explosionEvt, (payload) => {
                        if (!payload || !payload.position) return;
                        const isAiOwned = Boolean(payload.isEnemyThrowable);
                        if (!isAiOwned) {
                            this.applyExplosionDamage(
                                payload.position,
                                payload.radius || 8.5,
                                payload.damage || 160
                            );
                        }
                        this._registerDangerZone(payload.position, (payload.radius || 8.5) + 2.5, 1.4);
                        this._alertNearbyAgents(payload.position, TACTICAL_AI_CONFIG.explosionAudioRange, true, 0.8);
                    })
                );
            }

            // 監聽玩家開火與子彈壓制
            const fireEvents = [
                Events.WEAPON_FIRE,
                Events.WEAPON_SHOOT,
                Events.FIRE_WEAPON,
                Events.BALLISTICS_FIRE,
                Events.SHOT_FIRED
            ].filter(Boolean);

            for (let i = 0; i < fireEvents.length; i = i + 1) {
                this._unsubscribers.push(
                    EventBus.on(fireEvents[i], (payload) => {
                        const isEnemyShot = Boolean(payload && (payload.enemyId || payload.shooterId || payload.enemy));
                        if (isEnemyShot) return;

                        const origin = payload && (payload.origin || payload.position);
                        const isSuppressed = Boolean(payload && (payload.suppressed || payload.isSuppressed));
                        const audioRadius = isSuppressed
                            ? TACTICAL_AI_CONFIG.suppressedAudioRange
                            : TACTICAL_AI_CONFIG.gunshotAudioRange;

                        if (origin) {
                            this._alertNearbyAgents(origin, audioRadius, false, isSuppressed ? 1.8 : 0.9);
                        }

                        // 若玩家朝某個 AI 附近射擊，增加該 AI 的火力壓制值
                        const aimDir = payload && (payload.direction || payload.dir);
                        if (origin && aimDir) {
                            this._applyBulletSuppression(origin, aimDir);
                        }
                    })
                );
            }

            // 監聽手榴彈拋出警告事件（若外部系統發出）
            const grenadeEvt = Events.GRENADE_THROWN || Events.EXPLOSION_WARNING || 'grenade:thrown';
            this._unsubscribers.push(
                EventBus.on(grenadeEvt, (payload) => {
                    if (!payload || payload.isEnemyThrowable) return;
                    const pos = payload.position || payload.targetPos || payload.origin;
                    if (pos) {
                        this._registerDangerZone(pos, 8.0, 2.2);
                        this._triggerGrenadeEvadeNear(pos, 8.0);
                    }
                })
            );

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this.clearAgents();
                        this._coverRefreshTimer = 0;
                    })
                );
            }
        }

        // =====================================================================
        // 戰術無線電語音與肢體手勢系統
        // =====================================================================
        _broadcastTacticalCallout(ag, calloutKey, targetPos) {
            if (!ag || !calloutKey) return;
            const info = RADIO_CALLOUTS[calloutKey];
            if (!info) return;

            ag.handSignal = info.gesture;
            ag.handSignalTimer = 1.35;

            if (this._radioGlobalCooldown > 0 && calloutKey !== 'FRAG_OUT' && calloutKey !== 'FLASH_OUT') {
                return;
            }
            this._radioGlobalCooldown = TACTICAL_AI_CONFIG.radioGlobalCooldown;

            const payload = {
                enemyId: ag.id,
                role: ag.role,
                personality: ag.personality,
                code: info.code,
                text: info.text,
                gesture: info.gesture,
                position: ag.soldier && ag.soldier.position
                    ? { x: ag.soldier.position.x, y: ag.soldier.position.y || 0, z: ag.soldier.position.z }
                    : null,
                targetPos: targetPos || null,
                timestamp: Date.now()
            };

            this._lastRadioLog = payload;

            if (EventBus) {
                const evtName = Events.TACTICAL_RADIO_CALLOUT || Events.ENEMY_RADIO || 'enemy:radio_callout';
                EventBus.emit(evtName, payload);

                const gestureEvt = Events.TACTICAL_HAND_SIGNAL || 'enemy:hand_signal';
                EventBus.emit(gestureEvt, {
                    enemyId: ag.id,
                    gesture: info.gesture,
                    duration: ag.handSignalTimer
                });
            }

            // 若音效模組支援無線電提示音，輕量觸發
            const audioMod = TacticalWarfare.AudioProcedural || TacticalWarfare.AudioFoleyEnv;
            if (audioMod && typeof audioMod.playRadioChirp === 'function') {
                audioMod.playRadioChirp(payload.position);
            }
        }

        // =====================================================================
        // 場景掩體掃描與空間阻擋工具
        // =====================================================================
        _refreshCoverCache() {
            const boxes = [];
            const seen = new Set();

            const addRawBox = (item) => {
                if (!item || seen.has(item)) return;
                seen.add(item);
                if (item.active === false || item.enabled === false || item.isObstacle === false) return;

                let minX, maxX, minY, maxY, minZ, maxZ;
                const b = item.box || item.aabb || item.bounds || item;
                if (typeof b.minX === 'number' && typeof b.maxX === 'number'
                    && typeof b.minZ === 'number' && typeof b.maxZ === 'number') {
                    minX = b.minX;
                    maxX = b.maxX;
                    minY = typeof b.minY === 'number' ? b.minY : 0;
                    maxY = typeof b.maxY === 'number' ? b.maxY : 2.5;
                    minZ = b.minZ;
                    maxZ = b.maxZ;
                } else {
                    const pos = item.position || (item.mesh && item.mesh.position);
                    const size = item.size || item.halfExtents || item.extents;
                    if (!pos || typeof pos.x !== 'number' || typeof pos.z !== 'number') return;
                    const hx = size && typeof size.x === 'number' ? (size.x > 4 ? size.x * 0.5 : size.x) : 0.7;
                    const hz = size && typeof size.z === 'number' ? (size.z > 4 ? size.z * 0.5 : size.z) : 0.7;
                    const hy = size && typeof size.y === 'number' ? size.y : 2.2;
                    const baseY = typeof pos.y === 'number' ? pos.y : 0;
                    minX = pos.x - hx;
                    maxX = pos.x + hx;
                    minY = baseY;
                    maxY = baseY + hy;
                    minZ = pos.z - hz;
                    maxZ = pos.z + hz;
                }

                const w = maxX - minX;
                const d = maxZ - minZ;
                const h = maxY - minY;
                // 允許大型建築物（最大 250m）與半身掩體（>= 0.70m）納入視線遮擋計算
                if (w < 0.35 || d < 0.35 || w > 250 || d > 250 || h < 0.70) return;

                boxes.push({
                    id: 'cov_' + boxes.length,
                    minX: minX,
                    maxX: maxX,
                    minY: minY,
                    maxY: maxY,
                    minZ: minZ,
                    maxZ: maxZ,
                    cx: (minX + maxX) * 0.5,
                    cz: (minZ + maxZ) * 0.5,
                    halfX: w * 0.5,
                    halfZ: d * 0.5,
                    height: h
                });
            };

            const addCol = (col) => {
                if (!col) return;
                if (Array.isArray(col)) {
                    for (let i = 0; i < col.length; i = i + 1) addRawBox(col[i]);
                } else if (typeof col.forEach === 'function') {
                    col.forEach((v) => addRawBox(v));
                }
            };

            const sources = [
                this.physics || TacticalWarfare.PhysicsCollision,
                TacticalWarfare.MapPropsCovers,
                TacticalWarfare.MapBuildings
            ];

            for (let i = 0; i < sources.length; i = i + 1) {
                const src = sources[i];
                if (!src) continue;
                if (typeof src.getObstacles === 'function') addCol(src.getObstacles());
                if (typeof src.getColliders === 'function') addCol(src.getColliders());
                if (typeof src.getCovers === 'function') addCol(src.getCovers());
                if (typeof src.getBoxes === 'function') addCol(src.getBoxes());
                addCol(src.obstacles);
                addCol(src.colliders);
                addCol(src.covers);
                addCol(src.boxes);
                addCol(src.staticBoxes);
            }

            this._coverBoxes = boxes;
            this._coverRefreshTimer = TACTICAL_AI_CONFIG.coverRefreshInterval;
        }

        _isPointBlockedByCover(x, z, margin) {
            const m = typeof margin === 'number' ? margin : 0.48;
            for (let i = 0; i < this._coverBoxes.length; i = i + 1) {
                if (pointInsideBox2D(x, z, this._coverBoxes[i], m)) return true;
            }
            return false;
        }

        _isSightBlockedByBoxes(ax, az, bx, bz, targetEyeY) {
            const eyeY = typeof targetEyeY === 'number' ? targetEyeY : 1.55;
            for (let i = 0; i < this._coverBoxes.length; i = i + 1) {
                const box = this._coverBoxes[i];
                // 只要掩體頂端高於目標視線高度（例如玩家躲進掩體或蹲下），即判定視線完全被遮擋
                if (box.maxY < eyeY - 0.12 && box.height < 1.15) continue;
                if (segmentIntersectsBox2D(ax, az, bx, bz, box)) return true;
            }
            return false;
        }

        // =====================================================================
        // 聲學感知、子彈壓制與危險區（手榴彈）偵測（嚴格限制 40m 內且不透視）
        // =====================================================================
        _alertNearbyAgents(soundPos, radius, isExplosion, errorScale) {
            const cappedRadius = Math.min(radius, TACTICAL_AI_CONFIG.maxVisionRange);
            const rSq = cappedRadius * cappedRadius;
            const errMult = typeof errorScale === 'number' ? errorScale : 1.0;

            this._agents.forEach((ag) => {
                if (!ag || ag.hp <= 0 || !ag.soldier || !ag.soldier.alive || !ag.soldier.position) return;
                const dSq = horizontalDistSq(ag.soldier.position, soundPos);
                if (dSq > rSq) return;

                const dist = Math.sqrt(dSq);
                const proximity = clamp(1.0 - dist / Math.max(1, cappedRadius), 0.25, 1.0);
                ag.awareness = clamp(ag.awareness + (isExplosion ? 0.85 : 0.45 * proximity), 0, 1);
                ag.suppressionLevel = clamp(ag.suppressionLevel + (isExplosion ? 0.75 * proximity : 0.15 * proximity), 0, 1);
                ag.underFireTimer = Math.max(ag.underFireTimer, isExplosion ? 2.2 : 0.85);

                // 沒有直接視線時，僅標記聲源大概方向（含距離誤差），絕不鎖定玩家即時位置
                if (!ag.hasLineOfSight) {
                    const jitter = clamp(dist * 0.14 * errMult, 1.2, 4.8);
                    ag.lastKnownPlayerPos = {
                        x: soundPos.x + randRange(-jitter, jitter),
                        y: soundPos.y || 0,
                        z: soundPos.z + randRange(-jitter, jitter)
                    };
                    ag.memoryTimer = Math.max(ag.memoryTimer, TACTICAL_AI_CONFIG.memoryDuration * 0.65);

                    if (ag.state === 'patrol' || ag.state === 'search_sweep') {
                        ag.state = isExplosion ? 'take_cover' : 'investigate';
                        ag.stateTimer = randRange(1.8, 3.2);
                        ag.tacticalMovePos = null;
                        if (isExplosion) {
                            this._broadcastTacticalCallout(ag, 'TAKING_FIRE', ag.lastKnownPlayerPos);
                        }
                    }
                }
            });
        }

        _applyBulletSuppression(origin, dir) {
            const dx = dir.x || 0;
            const dz = dir.z || 0;
            const len = Math.hypot(dx, dz);
            if (len < 1e-4) return;
            const nx = dx / len;
            const nz = dz / len;

            this._agents.forEach((ag) => {
                if (!ag || ag.hp <= 0 || !ag.soldier || !ag.soldier.alive || !ag.soldier.position) return;
                const relX = ag.soldier.position.x - origin.x;
                const relZ = ag.soldier.position.z - origin.z;
                const along = relX * nx + relZ * nz;
                if (along < 1.0 || along > 45.0) return;

                const perpDist = Math.abs(relX * (-nz) + relZ * nx);
                if (perpDist <= 2.4) {
                    const supGain = clamp((2.4 - perpDist) / 2.4, 0.15, 0.55);
                    ag.suppressionLevel = clamp(ag.suppressionLevel + supGain, 0, 1);
                    ag.underFireTimer = Math.max(ag.underFireTimer, 1.35);
                    ag.awareness = clamp(ag.awareness + 0.35, 0, 1);

                    if (ag.suppressionLevel >= 0.72 && !ag.isEvading && ag.evadeCooldown <= 0 && !ag.isReloading) {
                        this._triggerTacticalEvade(ag, origin);
                    }
                }
            });
        }

        _registerDangerZone(pos, radius, ttl) {
            this._incomingDangerZones.push({
                x: pos.x,
                y: pos.y || 0,
                z: pos.z,
                radius: radius || 7.5,
                timer: ttl || 1.8
            });
        }

        _triggerGrenadeEvadeNear(dangerPos, radius) {
            const rSq = radius * radius;
            this._agents.forEach((ag) => {
                if (!ag || ag.hp <= 0 || !ag.soldier || !ag.soldier.alive || !ag.soldier.position) return;
                if (horizontalDistSq(ag.soldier.position, dangerPos) <= rSq) {
                    this._triggerTacticalEvade(ag, dangerPos);
                }
            });
        }

        _triggerTacticalEvade(ag, hazardPos) {
            if (!ag || !ag.soldier || !ag.soldier.position || ag.isEvading) return;
            const sPos = ag.soldier.position;
            const awayX = sPos.x - (hazardPos ? hazardPos.x : sPos.x);
            const awayZ = sPos.z - (hazardPos ? hazardPos.z : sPos.z - 1);
            const len = Math.hypot(awayX, awayZ) || 1;
            const dirX = awayX / len;
            const dirZ = awayZ / len;
            const sideX = -dirZ * ag.strafeDir;
            const sideZ = dirX * ag.strafeDir;

            let evX = dirX * 0.65 + sideX * 0.75;
            let evZ = dirZ * 0.65 + sideZ * 0.75;
            const evLen = Math.hypot(evX, evZ) || 1;
            evX /= evLen;
            evZ /= evLen;

            if (this._isPointBlockedByCover(sPos.x + evX * 2.0, sPos.z + evZ * 2.0, 0.5)) {
                evX = dirX * 0.65 - sideX * 0.75;
                evZ = dirZ * 0.65 - sideZ * 0.75;
                const nLen = Math.hypot(evX, evZ) || 1;
                evX /= nLen;
                evZ /= nLen;
            }

            ag.isEvading = true;
            ag.evadeTimer = 0.48;
            ag.evadeCooldown = randRange(3.2, 5.0);
            ag.evadeDir = { x: evX, z: evZ };
            ag.isPeeking = false;
            ag.isCrouching = true;
            ag.state = 'evade_roll';
            ag.stateTimer = 0.52;

            // 翻滾後立即重新評估新掩體
            const threat = ag.lastKnownPlayerPos || this._squadLastKnownPos || hazardPos;
            const newCover = threat ? this._findBestCoverSpot(ag, threat, true) : null;
            if (newCover) {
                this._assignCover(ag, newCover);
            }
            this._broadcastTacticalCallout(ag, 'TAKING_FIRE', threat);
        }

        // =====================================================================
        // 代理註冊與狀態查詢
        // =====================================================================
        _buildPatrolWaypoints(spawnPos, index) {
            const baseX = spawnPos.x;
            const baseZ = spawnPos.z;
            const dir = index % 2 === 0 ? 1 : -1;
            return [
                { x: baseX + dir * 4.8, y: spawnPos.y || 0, z: baseZ + 2.4 },
                { x: baseX + dir * 6.5, y: spawnPos.y || 0, z: baseZ - 3.6 },
                { x: baseX - dir * 3.8, y: spawnPos.y || 0, z: baseZ - 2.2 },
                { x: baseX, y: spawnPos.y || 0, z: baseZ + 3.8 }
            ];
        }

        registerAgent(soldier, customHp) {
            if (!soldier || !soldier.id) return null;
            const hp = typeof customHp === 'number' && customHp > 0 ? customHp : TACTICAL_AI_CONFIG.defaultHp;
            const spawnPos = soldier.position
                ? { x: soldier.position.x, y: soldier.position.y || 0, z: soldier.position.z }
                : { x: 0, y: 0, z: -18 };

            const index = this._agents.size;
            const personalityName = PERSONALITY_ORDER[index % PERSONALITY_ORDER.length];
            const flankDir = index % 2 === 0 ? 1 : -1;

            const agent = {
                id: soldier.id,
                soldier: soldier,
                hp: hp,
                maxHp: hp,
                personality: personalityName,
                profile: PERSONALITIES[personalityName],
                role: 'rifleman', // 'suppressor' | 'flanker' | 'assault' | 'anchor' | 'rifleman'
                state: 'patrol',
                stateTimer: randRange(1.4, 2.8),

                // 多層級感官與 LKP 記憶
                awareness: 0,
                hasLineOfSight: false,
                hadLineOfSightLastFrame: false,
                inCoreVision: false,
                timeSinceLos: 99,
                memoryTimer: 0,
                lastKnownPlayerPos: null,
                lastSeenPlayerVel: { x: 0, z: 0 },
                predictedSearchPos: null,
                searchSweepPhase: 0,

                // 瞄準、反應、彈藥、壓制與手勢
                hasAcquiredTarget: false,
                acquireTimer: randRange(TACTICAL_AI_CONFIG.reactionDelayMin, TACTICAL_AI_CONFIG.reactionDelayMax),
                aimWarmup: 0,
                flinchTimer: 0,
                underFireTimer: 0,
                suppressionLevel: 0,
                recentHitsCount: 0,
                recentHitResetTimer: 0,
                ammo: TACTICAL_AI_CONFIG.magazineSize,
                maxAmmo: TACTICAL_AI_CONFIG.magazineSize,
                isReloading: false,
                reloadTimer: 0,
                fireTimer: randRange(0.25, 0.55),
                burstRemaining: 0,
                suppressTimer: 0,
                isBlindFiring: false,
                handSignal: null,
                handSignalTimer: 0,

                // 翻滾閃避與姿勢
                isEvading: false,
                evadeTimer: 0,
                evadeCooldown: 0,
                evadeDir: { x: 0, z: 1 },
                isCrouching: false,
                isSliding: false,
                isPeeking: false,
                peekSide: flankDir,
                peekPhase: 'hidden', // 'hidden' | 'peeking' | 'blind_fire'
                peekPhaseTimer: randRange(0.7, 1.3),

                // 步態與移動（對接 27 v23）
                isMoving: false,
                isWalking: false,
                isRunning: false,
                isSprinting: false,
                isStrafing: false,
                strafeDir: flankDir,
                strafeTimer: randRange(0.75, 1.55),
                counterStrafePause: 0,
                patrolPauseTimer: 0,
                scanYawOffset: 0,
                scanDir: flankDir,

                speed: 0,
                forwardSpeed: 0,
                rightSpeed: 0,
                velocity: { x: 0, y: 0, z: 0 },
                flankDir: flankDir,

                // 巡邏與掩體目標
                waypoints: this._buildPatrolWaypoints(spawnPos, index),
                waypointIdx: 0,
                anchorPos: spawnPos,
                tacticalMovePos: null,
                activeCover: null,
                aimTarget: null
            };

            this._agents.set(soldier.id, agent);
            return agent;
        }

        getAgent(soldierId) {
            return this._agents.get(soldierId) || null;
        }

        getEnemyState(soldierId) {
            const ag = this._agents.get(soldierId);
            if (!ag) return null;
            return {
                id: ag.id,
                hp: ag.hp,
                maxHp: ag.maxHp,
                role: ag.role,
                personality: ag.personality,
                state: ag.state,
                isCrouching: ag.isCrouching,
                isSliding: ag.isSliding,
                isPeeking: ag.isPeeking,
                peekSide: ag.peekSide,
                isReloading: ag.isReloading,
                isBlindFiring: ag.isBlindFiring,
                isMoving: ag.isMoving,
                isWalking: ag.isWalking,
                isRunning: ag.isRunning,
                isSprinting: ag.isSprinting,
                isStrafing: ag.isStrafing,
                strafeDir: ag.strafeDir,
                forwardSpeed: ag.forwardSpeed,
                rightSpeed: ag.rightSpeed,
                speed: ag.speed,
                velocity: ag.velocity,
                hasLineOfSight: ag.hasLineOfSight,
                alerted: ag.awareness > 0.25 || ag.hasLineOfSight || Boolean(ag.lastKnownPlayerPos),
                hasTarget: ag.hasLineOfSight || Boolean(ag.lastKnownPlayerPos),
                aimTarget: ag.aimTarget,
                handSignal: ag.handSignal,
                suppressionLevel: ag.suppressionLevel,
                position: ag.soldier && ag.soldier.position ? ag.soldier.position : null,
                yaw: ag.soldier && typeof ag.soldier.yaw === 'number' ? ag.soldier.yaw : 0
            };
        }

        getAliveCount() {
            let count = 0;
            this._agents.forEach((ag) => {
                if (ag && ag.hp > 0 && ag.soldier && ag.soldier.alive) count += 1;
            });
            return count;
        }

        getSquadStatus() {
            const members = [];
            this._agents.forEach((ag) => {
                if (!ag || ag.hp <= 0) return;
                members.push({
                    id: ag.id,
                    role: ag.role,
                    personality: ag.personality,
                    state: ag.state,
                    hp: ag.hp,
                    ammo: ag.ammo,
                    hasLOS: ag.hasLineOfSight,
                    suppression: ag.suppressionLevel
                });
            });
            return {
                aliveCount: members.length,
                squadLastKnownPos: this._squadLastKnownPos,
                squadMemoryTimer: this._squadMemoryTimer,
                throwableCooldown: this._squadThrowableCooldown,
                lastRadio: this._lastRadioLog,
                members: members
            };
        }

        // =====================================================================
        // 受傷、擊殺與爆炸反應
        // =====================================================================
        applyDamageToEnemy(soldierId, damage, hitPoint, isHeadshot) {
            const ag = this._agents.get(soldierId);
            if (!ag || ag.hp <= 0) return false;

            const actualDmg = Math.max(0, typeof damage === 'number' ? damage : 0);
            ag.hp = Math.max(0, ag.hp - actualDmg);
            ag.awareness = 1.0;
            ag.flinchTimer = Math.max(ag.flinchTimer, isHeadshot ? 0.58 : 0.34);
            ag.underFireTimer = Math.max(ag.underFireTimer, 2.4);
            ag.suppressionLevel = clamp(ag.suppressionLevel + (isHeadshot ? 0.65 : 0.38), 0, 1);
            ag.recentHitsCount += 1;
            ag.recentHitResetTimer = 2.0;

            if (ag.hp <= 0) {
                const deathPos = ag.soldier && ag.soldier.position
                    ? { x: ag.soldier.position.x, y: ag.soldier.position.y || 0, z: ag.soldier.position.z }
                    : null;

                if (ag.activeCover && ag.activeCover.key) {
                    this._claimedCoverMap.delete(ag.activeCover.key);
                }
                if (ag.soldier && typeof ag.soldier.markDead === 'function') {
                    ag.soldier.markDead();
                }
                this._agents.delete(soldierId);

                if (deathPos) {
                    const threatHint = ag.lastKnownPlayerPos || this._squadLastKnownPos || deathPos;
                    this._alertNearbyAgents(threatHint, 30.0, false, 0.75);
                    this._agents.forEach((mate) => {
                        if (mate && mate.hp > 0) {
                            this._broadcastTacticalCallout(mate, 'MAN_DOWN', threatHint);
                        }
                    });
                }

                if (EventBus && Events.ENEMY_KILL) {
                    EventBus.emit(Events.ENEMY_KILL, {
                        enemyId: soldierId,
                        enemy: ag.soldier,
                        point: hitPoint || deathPos,
                        isHeadshot: Boolean(isHeadshot)
                    });
                }
                return true;
            }

            // 推估子彈來源方向並立即警覺
            if (ag.soldier && ag.soldier.position && !ag.hasLineOfSight) {
                const sPos = ag.soldier.position;
                let threatPos = this._squadLastKnownPos ? {
                    x: this._squadLastKnownPos.x,
                    y: this._squadLastKnownPos.y || 0,
                    z: this._squadLastKnownPos.z
                } : null;

                if (!threatPos && hitPoint && typeof hitPoint.x === 'number' && typeof hitPoint.z === 'number') {
                    const hdx = hitPoint.x - sPos.x;
                    const hdz = hitPoint.z - sPos.z;
                    const hlen = Math.hypot(hdx, hdz) || 1;
                    threatPos = {
                        x: sPos.x + (hdx / hlen) * 14.0,
                        y: sPos.y || 0,
                        z: sPos.z + (hdz / hlen) * 14.0
                    };
                }
                if (threatPos) {
                    ag.lastKnownPlayerPos = threatPos;
                    ag.memoryTimer = TACTICAL_AI_CONFIG.memoryDuration;
                }
            }

            // 受擊反應：重傷或連挨多槍時，優先尋找掩體或戰術翻滾閃避
            const hpRatio = ag.hp / Math.max(1, ag.maxHp);
            if (!ag.isReloading && (hpRatio <= 0.48 || ag.recentHitsCount >= 2)) {
                ag.recentHitsCount = 0;
                const threat = ag.lastKnownPlayerPos || this._squadLastKnownPos;
                if (ag.suppressionLevel >= 0.75 && ag.evadeCooldown <= 0 && !ag.isEvading) {
                    this._triggerTacticalEvade(ag, threat);
                    return false;
                }

                const cover = threat ? this._findBestCoverSpot(ag, threat, true) : null;
                if (cover) {
                    this._assignCover(ag, cover);
                    ag.state = 'take_cover';
                    ag.stateTimer = randRange(1.8, 3.0);
                    ag.isCrouching = hpRatio <= 0.36;
                    this._broadcastTacticalCallout(ag, 'TAKING_FIRE', threat);
                } else {
                    ag.strafeDir *= -1;
                    ag.flankDir = ag.strafeDir;
                    ag.state = 'strafe_duel';
                    ag.stateTimer = randRange(1.2, 2.0);
                    ag.counterStrafePause = 0;
                }
            }

            return false;
        }

        applyExplosionDamage(origin, radius, maxDamage) {
            if (!origin) return;
            const r = typeof radius === 'number' && radius > 0 ? radius : 8.5;
            const dmgCap = typeof maxDamage === 'number' && maxDamage > 0 ? maxDamage : 160;

            const ids = Array.from(this._agents.keys());
            for (let i = 0; i < ids.length; i = i + 1) {
                const id = ids[i];
                const ag = this._agents.get(id);
                if (!ag || ag.hp <= 0 || !ag.soldier || !ag.soldier.position) continue;

                const dx = ag.soldier.position.x - origin.x;
                const dy = (ag.soldier.position.y + 0.9) - origin.y;
                const dz = ag.soldier.position.z - origin.z;
                const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (dist >= r) continue;

                const falloff = clamp(1 - dist / r, 0.1, 1);
                const dealt = Math.round(dmgCap * falloff);
                this.applyDamageToEnemy(id, dealt, {
                    x: ag.soldier.position.x,
                    y: ag.soldier.position.y + 1.0,
                    z: ag.soldier.position.z
                }, false);
            }
        }

        // =====================================================================
        // 多層級視覺偵測（核心視野 + 餘光視野 + 姿態/光影權重）
        // =====================================================================
        _getPlayerStealthMultiplier(playerCtx) {
            let mult = 1.0;
            const isCrouching = Boolean(
                (playerCtx && playerCtx.isCrouching) ||
                (GameState && typeof GameState.get === 'function' && GameState.get('player.isCrouching', false))
            );
            const isSprinting = Boolean(
                (playerCtx && playerCtx.isSprinting) ||
                (GameState && typeof GameState.get === 'function' && GameState.get('player.isSprinting', false))
            );
            const isMoving = Boolean(
                (playerCtx && playerCtx.isMoving) ||
                (GameState && typeof GameState.get === 'function' && GameState.get('player.isMoving', false))
            );
            const inShadow = Boolean(
                (playerCtx && (playerCtx.inShadow || playerCtx.lowLight)) ||
                (GameState && typeof GameState.get === 'function' && GameState.get('player.inShadow', false))
            );

            if (isCrouching) mult *= TACTICAL_AI_CONFIG.crouchVisibilityMult;
            if (inShadow && !isSprinting) mult *= TACTICAL_AI_CONFIG.shadowVisibilityMult;
            if (isSprinting) mult *= TACTICAL_AI_CONFIG.sprintVisibilityMult;
            else if (!isMoving) mult *= 0.88;

            return clamp(mult, 0.42, 1.45);
        }

        _checkVision(soldier, targetPos, alerted, stealthMult) {
            if (!soldier || !soldier.position || !targetPos) {
                return { inFov: false, isCore: false, detectionWeight: 0 };
            }

            const dx = targetPos.x - soldier.position.x;
            const dz = targetPos.z - soldier.position.z;
            const dist = Math.hypot(dx, dz);

            // 硬性規定：無論任何狀態（衝刺、警戒、開火），超過 40 公尺絕對看不見
            if (dist > TACTICAL_AI_CONFIG.maxVisionRange) {
                return { inFov: false, isCore: false, detectionWeight: 0 };
            }

            const effectiveMaxRange = Math.min(
                TACTICAL_AI_CONFIG.maxVisionRange,
                TACTICAL_AI_CONFIG.detectionRange * stealthMult
            );
            if (dist > effectiveMaxRange) {
                return { inFov: false, isCore: false, detectionWeight: 0 };
            }

            if (dist <= TACTICAL_AI_CONFIG.closePresenceRadius) {
                return { inFov: true, isCore: true, detectionWeight: 1.25 };
            }

            const yaw = typeof soldier.yaw === 'number' ? soldier.yaw : 0;
            const fwdX = -Math.sin(yaw);
            const fwdZ = -Math.cos(yaw);
            const dot = clamp((dx / dist) * fwdX + (dz / dist) * fwdZ, -1, 1);
            const angle = Math.abs(normalizeAngleRad(Math.acos(dot)));

            const maxLimit = alerted
                ? TACTICAL_AI_CONFIG.alertedFovHalfAngleRad
                : TACTICAL_AI_CONFIG.peripheralFovHalfAngleRad;

            if (angle > maxLimit) {
                return { inFov: false, isCore: false, detectionWeight: 0 };
            }

            // 區分核心視野（高銳度、快速鎖定）與餘光視野（較慢察覺）
            if (angle <= TACTICAL_AI_CONFIG.coreFovHalfAngleRad) {
                const coreNorm = 1.0 - (angle / TACTICAL_AI_CONFIG.coreFovHalfAngleRad) * 0.25;
                return {
                    inFov: true,
                    isCore: true,
                    detectionWeight: clamp(coreNorm * stealthMult, 0.55, 1.35)
                };
            }

            const periphSpan = Math.max(0.1, maxLimit - TACTICAL_AI_CONFIG.coreFovHalfAngleRad);
            const periphT = (angle - TACTICAL_AI_CONFIG.coreFovHalfAngleRad) / periphSpan;
            const periphWeight = lerp(0.58, 0.22, clamp(periphT, 0, 1)) * stealthMult;
            return {
                inFov: true,
                isCore: false,
                detectionWeight: clamp(periphWeight, 0.16, 0.75)
            };
        }

        _checkLineOfSight(fromPos, toPos) {
            const dx = toPos.x - fromPos.x;
            const dy = toPos.y - fromPos.y;
            const dz = toPos.z - fromPos.z;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

            // 超過 40m 強制無視線
            if (dist > TACTICAL_AI_CONFIG.maxVisionRange) return false;
            if (dist < 0.25) return true;

            // 第一層：掩體／牆體 2D+高度 空間遮擋檢查（防止物理網格漏檢）
            if (this._isSightBlockedByBoxes(fromPos.x, fromPos.z, toPos.x, toPos.z, toPos.y)) {
                return false;
            }

            // 第二層：3D 物理世界射線檢測（收緊容差至 0.08m，防止貼薄牆被透視）
            const THREE = global.THREE;
            if (THREE && this.physics && typeof this.physics.raycastCombat === 'function') {
                const origin = new THREE.Vector3(fromPos.x, fromPos.y, fromPos.z);
                const dir = new THREE.Vector3(dx / dist, dy / dist, dz / dist);

                const hit = this.physics.raycastCombat(origin, dir, {
                    maxDistance: dist,
                    checkEnemies: false,
                    checkExplosives: false,
                    checkWorld: true,
                    checkProps: true,
                    checkBuildings: true
                });

                if (hit && typeof hit.distance === 'number' && hit.distance < dist - 0.08) {
                    return false;
                }
            }

            return true;
        }

        // =====================================================================
        // 動態空間掩體評估（視線遮蔽 + 探頭射擊角度 + 戰況適應）
        // =====================================================================
        _assignCover(ag, coverInfo) {
            if (ag.activeCover && ag.activeCover.key) {
                if (this._claimedCoverMap.get(ag.activeCover.key) === ag.id) {
                    this._claimedCoverMap.delete(ag.activeCover.key);
                }
            }
            ag.activeCover = coverInfo || null;
            if (coverInfo && coverInfo.key) {
                this._claimedCoverMap.set(coverInfo.key, ag.id);
            }
        }

        _findBestCoverSpot(ag, threatPos, forceRelocate) {
            if (!ag || !ag.soldier || !ag.soldier.position || !threatPos || this._coverBoxes.length === 0) {
                return null;
            }

            const sPos = ag.soldier.position;
            const prof = ag.profile;
            const idealDist = (prof.preferredDistMin + prof.preferredDistMax) * 0.5;

            let best = null;
            let bestScore = -Infinity;

            for (let i = 0; i < this._coverBoxes.length; i = i + 1) {
                const box = this._coverBoxes[i];
                const distToBox = Math.hypot(box.cx - sPos.x, box.cz - sPos.z);
                if (distToBox < TACTICAL_AI_CONFIG.coverSearchMinDist || distToBox > TACTICAL_AI_CONFIG.coverSearchMaxDist) {
                    continue;
                }

                const fromThreatX = box.cx - threatPos.x;
                const fromThreatZ = box.cz - threatPos.z;
                const tDist = Math.hypot(fromThreatX, fromThreatZ) || 1;
                const dirX = fromThreatX / tDist;
                const dirZ = fromThreatZ / tDist;

                let hideX = box.cx;
                let hideZ = box.cz;
                let edgeAxisX = 0;
                let edgeAxisZ = 0;
                let halfSpan = 0.8;

                if (Math.abs(dirX) >= Math.abs(dirZ)) {
                    const signX = dirX >= 0 ? 1 : -1;
                    hideX = (signX > 0 ? box.maxX : box.minX) + signX * TACTICAL_AI_CONFIG.coverStandOff;
                    hideZ = box.cz;
                    edgeAxisX = 0;
                    edgeAxisZ = 1;
                    halfSpan = box.halfZ + TACTICAL_AI_CONFIG.coverPeekOutOffset;
                } else {
                    const signZ = dirZ >= 0 ? 1 : -1;
                    hideX = box.cx;
                    hideZ = (signZ > 0 ? box.maxZ : box.minZ) + signZ * TACTICAL_AI_CONFIG.coverStandOff;
                    edgeAxisX = 1;
                    edgeAxisZ = 0;
                    halfSpan = box.halfX + TACTICAL_AI_CONFIG.coverPeekOutOffset;
                }

                const key = box.id + '_' + Math.round(hideX) + '_' + Math.round(hideZ);
                if (forceRelocate && ag.activeCover && ag.activeCover.key === key) {
                    continue;
                }

                const claimedBy = this._claimedCoverMap.get(key);
                if (claimedBy && claimedBy !== ag.id) continue;
                if (this._isPointBlockedByCover(hideX, hideZ, 0.42)) continue;

                // 條件1：隱蔽點必須真正能阻擋玩家視線
                const blocked = this._isSightBlockedByBoxes(hideX, hideZ, threatPos.x, threatPos.z);
                if (!blocked) continue;

                // 條件2：避免選在手榴彈危險區內
                let inDanger = false;
                for (let d = 0; d < this._incomingDangerZones.length; d = d + 1) {
                    const dz = this._incomingDangerZones[d];
                    if (Math.hypot(hideX - dz.x, hideZ - dz.z) < dz.radius) {
                        inDanger = true;
                        break;
                    }
                }
                if (inDanger) continue;

                const travelDist = Math.hypot(hideX - sPos.x, hideZ - sPos.z);
                const distFromThreat = Math.hypot(hideX - threatPos.x, hideZ - threatPos.z);
                if (distFromThreat < 4.2) continue;

                // 條件3：評估左右探頭點是否具備無遮擋射擊角度
                const leftPeek = {
                    x: hideX - edgeAxisX * halfSpan,
                    y: sPos.y || 0,
                    z: hideZ - edgeAxisZ * halfSpan
                };
                const rightPeek = {
                    x: hideX + edgeAxisX * halfSpan,
                    y: sPos.y || 0,
                    z: hideZ + edgeAxisZ * halfSpan
                };

                const leftWalkable = !this._isPointBlockedByCover(leftPeek.x, leftPeek.z, 0.40);
                const rightWalkable = !this._isPointBlockedByCover(rightPeek.x, rightPeek.z, 0.40);
                if (!leftWalkable && !rightWalkable) continue;

                const leftHasAngle = leftWalkable && !this._isSightBlockedByBoxes(leftPeek.x, leftPeek.z, threatPos.x, threatPos.z);
                const rightHasAngle = rightWalkable && !this._isSightBlockedByBoxes(rightPeek.x, rightPeek.z, threatPos.x, threatPos.z);
                if (!leftHasAngle && !rightHasAngle) continue;

                let score = 0;
                score -= travelDist * 1.12;
                score -= Math.abs(distFromThreat - idealDist) * 0.62;
                if (box.height >= 1.55) score += 2.6;
                if (leftHasAngle && rightHasAngle) score += 1.4; // 雙側皆可閃身射擊加分
                if (ag.activeCover && ag.activeCover.key === key && ag.underFireTimer > 0.8) {
                    score -= 4.0;
                }

                if (score > bestScore) {
                    bestScore = score;
                    best = {
                        key: key,
                        box: box,
                        hidePos: { x: hideX, y: sPos.y || 0, z: hideZ },
                        leftPeekPos: leftHasAngle ? leftPeek : rightPeek,
                        rightPeekPos: rightHasAngle ? rightPeek : leftPeek,
                        hasBothAngles: leftHasAngle && rightHasAngle,
                        isLowCover: box.height < 1.45
                    };
                }
            }

            return best;
        }

        _steerAroundObstacles(pos, moveDirX, moveDirZ) {
            if (!pos || this._coverBoxes.length === 0) {
                return { x: moveDirX, z: moveDirZ };
            }

            const probeDist = 1.35;
            const aheadX = pos.x + moveDirX * probeDist;
            const aheadZ = pos.z + moveDirZ * probeDist;

            if (!this._isPointBlockedByCover(aheadX, aheadZ, 0.52)) {
                return { x: moveDirX, z: moveDirZ };
            }

            const angles = [0.55, -0.55, 1.05, -1.05, 1.55, -1.55];
            for (let i = 0; i < angles.length; i = i + 1) {
                const a = angles[i];
                const cosA = Math.cos(a);
                const sinA = Math.sin(a);
                const rx = moveDirX * cosA - moveDirZ * sinA;
                const rz = moveDirX * sinA + moveDirZ * cosA;
                if (!this._isPointBlockedByCover(pos.x + rx * probeDist, pos.z + rz * probeDist, 0.50)) {
                    return { x: rx, z: rz };
                }
            }

            return { x: -moveDirZ, z: moveDirX };
        }

        // =====================================================================
        // 小隊戰術投擲物系統（破片手榴彈 / 閃光彈逼出死角）
        // =====================================================================
        _trySquadTacticalThrow(ag, targetPos, distToTarget) {
            if (!ag || !targetPos || this._squadThrowableCooldown > 0) return false;
            if (ag.isReloading || ag.isEvading || ag.flinchTimer > 0) return false;
            if (distToTarget < TACTICAL_AI_CONFIG.throwableMinDist || distToTarget > TACTICAL_AI_CONFIG.throwableMaxDist) {
                return false;
            }
            if (Math.random() > ag.profile.throwAffinity) return false;

            // 決定投擲類型：有包抄隊友準備突入時優先丟閃光彈，否則丟破片手榴彈逼離掩體
            let hasActiveFlanker = false;
            this._agents.forEach((mate) => {
                if (mate && mate.id !== ag.id && mate.hp > 0 && mate.role === 'flanker' && mate.state === 'flank') {
                    hasActiveFlanker = true;
                }
            });

            const throwType = (hasActiveFlanker && Math.random() < 0.65) ? 'flashbang' : 'frag';
            this._squadThrowableCooldown = TACTICAL_AI_CONFIG.squadThrowableCooldown;

            const sPos = ag.soldier.position;
            const yaw = typeof ag.soldier.yaw === 'number' ? ag.soldier.yaw : 0;
            const spawnPos = {
                x: sPos.x - Math.sin(yaw) * 0.55,
                y: (sPos.y || 0) + 1.55,
                z: sPos.z - Math.cos(yaw) * 0.55
            };

            const flightTime = clamp(distToTarget / 15.5, 0.65, 1.35);
            const aimX = targetPos.x + randRange(-1.1, 1.1);
            const aimZ = targetPos.z + randRange(-1.1, 1.1);
            const vx = (aimX - spawnPos.x) / flightTime;
            const vz = (aimZ - spawnPos.z) / flightTime;
            const vy = ((targetPos.y || 0) - spawnPos.y + 0.5 * 18.0 * flightTime * flightTime) / flightTime;

            let mesh = null;
            const THREE = global.THREE;
            const scene = (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.scene)
                || (TacticalWarfare.MainBootstrap && TacticalWarfare.MainBootstrap.scene)
                || null;

            if (THREE && scene) {
                if (!this._throwableGroup) {
                    this._throwableGroup = new THREE.Group();
                    this._throwableGroup.name = 'EnemyTacticalThrowables';
                    scene.add(this._throwableGroup);
                }
                const geo = new THREE.SphereGeometry(0.085, 8, 8);
                const mat = new THREE.MeshStandardMaterial({
                    color: throwType === 'flashbang' ? 0xd9e4ec : 0x3b4d2b,
                    emissive: throwType === 'flashbang' ? 0x224466 : 0x220800,
                    roughness: 0.4,
                    metalness: 0.6
                });
                mesh = new THREE.Mesh(geo, mat);
                mesh.position.set(spawnPos.x, spawnPos.y, spawnPos.z);
                this._throwableGroup.add(mesh);
            }

            this._activeAiThrowables.push({
                type: throwType,
                ownerId: ag.id,
                pos: { x: spawnPos.x, y: spawnPos.y, z: spawnPos.z },
                vel: { x: vx, y: vy, z: vz },
                fuse: flightTime + 0.65,
                mesh: mesh
            });

            ag.fireTimer = Math.max(ag.fireTimer, 0.85);
            this._broadcastTacticalCallout(
                ag,
                throwType === 'flashbang' ? 'FLASH_OUT' : 'FRAG_OUT',
                { x: aimX, y: targetPos.y || 0, z: aimZ }
            );
            return true;
        }

        _updateAiThrowables(dt, playerPos) {
            if (this._activeAiThrowables.length === 0) return;
            const remaining = [];

            for (let i = 0; i < this._activeAiThrowables.length; i = i + 1) {
                const t = this._activeAiThrowables[i];
                t.fuse -= dt;
                t.vel.y -= 18.0 * dt;
                t.pos.x += t.vel.x * dt;
                t.pos.y += t.vel.y * dt;
                t.pos.z += t.vel.z * dt;

                if (t.pos.y <= 0.085) {
                    t.pos.y = 0.085;
                    t.vel.y = Math.abs(t.vel.y) * 0.28;
                    t.vel.x *= 0.62;
                    t.vel.z *= 0.62;
                }

                if (t.mesh) {
                    t.mesh.position.set(t.pos.x, t.pos.y, t.pos.z);
                    t.mesh.rotation.x += 9.0 * dt;
                    t.mesh.rotation.z += 7.0 * dt;
                }

                if (t.fuse <= 0) {
                    this._detonateAiThrowable(t, playerPos);
                    if (this._throwableGroup && t.mesh) {
                        this._throwableGroup.remove(t.mesh);
                        if (t.mesh.geometry) t.mesh.geometry.dispose();
                        if (t.mesh.material) t.mesh.material.dispose();
                    }
                } else {
                    remaining.push(t);
                }
            }

            this._activeAiThrowables = remaining;
        }

        _detonateAiThrowable(t, playerPos) {
            if (!t) return;
            if (t.type === 'frag') {
                const radius = TACTICAL_AI_CONFIG.fragBlastRadius;
                if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.spawnExplosion === 'function') {
                    TacticalWarfare.VfxParticleEngine.spawnExplosion(t.pos, radius);
                }
                if (EventBus && Events.EXPLOSION) {
                    EventBus.emit(Events.EXPLOSION, {
                        position: { x: t.pos.x, y: t.pos.y, z: t.pos.z },
                        radius: radius,
                        damage: TACTICAL_AI_CONFIG.fragMaxDamage,
                        isEnemyThrowable: true
                    });
                }

                if (playerPos) {
                    const dist = Math.hypot(playerPos.x - t.pos.x, playerPos.z - t.pos.z);
                    if (dist <= radius) {
                        const blocked = this._isSightBlockedByBoxes(t.pos.x, t.pos.z, playerPos.x, playerPos.z);
                        const coverMult = blocked ? 0.30 : 1.0;
                        const falloff = clamp(1.0 - dist / radius, 0.15, 1.0);
                        const dmg = Math.round(TACTICAL_AI_CONFIG.fragMaxDamage * falloff * coverMult);

                        if (dmg > 4 && EventBus && Events.PLAYER_DAMAGE) {
                            EventBus.emit(Events.PLAYER_DAMAGE, {
                                damage: dmg,
                                sourceId: t.ownerId,
                                sourcePos: { x: t.pos.x, y: t.pos.y + 0.5, z: t.pos.z },
                                isExplosion: true
                            });
                        }
                        if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.addShake === 'function') {
                            TacticalWarfare.CameraRigShake.addShake(clamp(0.42 * falloff, 0.1, 0.45));
                        }
                    }
                }
            } else {
                // 震撼閃光彈
                const radius = TACTICAL_AI_CONFIG.flashBlastRadius;
                if (playerPos) {
                    const dist = Math.hypot(playerPos.x - t.pos.x, playerPos.z - t.pos.z);
                    if (dist <= radius) {
                        const blocked = this._isSightBlockedByBoxes(t.pos.x, t.pos.z, playerPos.x, playerPos.z);
                        const intensity = clamp((1.0 - dist / radius) * (blocked ? 0.35 : 1.0), 0.12, 1.0);
                        if (EventBus) {
                            const flashEvt = Events.PLAYER_FLASHED || Events.FLASHBANG_DETONATED || 'player:flashed';
                            EventBus.emit(flashEvt, {
                                intensity: intensity,
                                duration: lerp(1.0, 2.8, intensity),
                                sourcePos: { x: t.pos.x, y: t.pos.y, z: t.pos.z }
                            });
                        }
                        if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.addShake === 'function') {
                            TacticalWarfare.CameraRigShake.addShake(0.32 * intensity);
                        }
                    }
                }
            }
        }

        // =====================================================================
        // 小隊協同作戰編組（火力壓制組 + 側翼包抄組）
        // =====================================================================
        _updateSquadTactics(aliveAgents, dt, playerAlive, playerPos) {
            if (this._radioGlobalCooldown > 0) {
                this._radioGlobalCooldown = Math.max(0, this._radioGlobalCooldown - dt);
            }
            if (this._squadThrowableCooldown > 0) {
                this._squadThrowableCooldown = Math.max(0, this._squadThrowableCooldown - dt);
            }

            if (this._squadCalloutPending) {
                this._squadCalloutPending.timer -= dt;
                if (this._squadCalloutPending.timer <= 0) {
                    this._squadLastKnownPos = {
                        x: this._squadCalloutPending.pos.x,
                        y: this._squadCalloutPending.pos.y,
                        z: this._squadCalloutPending.pos.z
                    };
                    this._squadLastKnownVel = {
                        x: this._squadCalloutPending.vel.x,
                        z: this._squadCalloutPending.vel.z
                    };
                    this._squadMemoryTimer = TACTICAL_AI_CONFIG.memoryDuration;
                    this._squadCalloutPending = null;
                }
            }

            if (this._squadMemoryTimer > 0) {
                this._squadMemoryTimer = Math.max(0, this._squadMemoryTimer - dt);
                if (this._squadMemoryTimer <= 0) {
                    this._squadLastKnownPos = null;
                }
            }

            if (!Array.isArray(aliveAgents) || aliveAgents.length === 0) return;

            // 統計誰正在直接交火，動態指派「火力壓制組」與「包抄組」
            let suppressorAssigned = 0;
            let flankerAssigned = 0;
            const maxFlankers = aliveAgents.length >= 3 ? 2 : (aliveAgents.length === 2 ? 1 : 0);

            for (let i = 0; i < aliveAgents.length; i = i + 1) {
                const ag = aliveAgents[i];
                const isCombatEngaged = ag.hasLineOfSight || Boolean(ag.lastKnownPlayerPos && ag.memoryTimer > 0);

                if (!isCombatEngaged) {
                    ag.role = ag.personality === 'anchor' ? 'anchor' : 'rifleman';
                    continue;
                }

                // 優先讓有視線或架槍型成員擔任火力壓制組
                if (suppressorAssigned === 0 && (ag.hasLineOfSight || ag.personality === 'anchor' || ag.personality === 'tactician')) {
                    ag.role = 'suppressor';
                    suppressorAssigned += 1;
                } else if (flankerAssigned < maxFlankers && (ag.personality === 'flanker' || ag.personality === 'aggressor') && ag.hp > ag.maxHp * 0.45) {
                    ag.role = 'flanker';
                    flankerAssigned += 1;
                } else if (ag.personality === 'anchor') {
                    ag.role = 'anchor';
                } else {
                    ag.role = 'assault';
                }
            }

            // 當目標藏身掩體後（無直接 LOS 但有 LKP），小隊協調投擲手榴彈/閃光彈逼出死角
            if (playerAlive && this._squadLastKnownPos && this._squadThrowableCooldown <= 0) {
                let anyDirectLos = false;
                let throwCandidate = null;
                let bestThrowDist = Infinity;

                for (let i = 0; i < aliveAgents.length; i = i + 1) {
                    const ag = aliveAgents[i];
                    if (ag.hasLineOfSight) anyDirectLos = true;
                    if (!ag.soldier || !ag.soldier.position || ag.isReloading || ag.isEvading) continue;
                    const d = Math.hypot(
                        this._squadLastKnownPos.x - ag.soldier.position.x,
                        this._squadLastKnownPos.z - ag.soldier.position.z
                    );
                    if (d >= TACTICAL_AI_CONFIG.throwableMinDist && d <= TACTICAL_AI_CONFIG.throwableMaxDist && d < bestThrowDist) {
                        bestThrowDist = d;
                        throwCandidate = ag;
                    }
                }

                if (!anyDirectLos && throwCandidate) {
                    this._trySquadTacticalThrow(throwCandidate, this._squadLastKnownPos, bestThrowDist);
                }
            }
        }

        // =====================================================================
        // 戰術決策大腦（狀態機轉換）
        // =====================================================================
        _startReload(ag, threatPos) {
            if (ag.isReloading) return;
            ag.isReloading = true;
            ag.reloadTimer = TACTICAL_AI_CONFIG.reloadDuration;
            ag.burstRemaining = 0;
            ag.isPeeking = false;
            ag.isBlindFiring = false;

            if (threatPos) {
                const cover = ag.activeCover || this._findBestCoverSpot(ag, threatPos, false);
                if (cover) {
                    this._assignCover(ag, cover);
                }
            }
            ag.state = 'reload_cover';
            ag.stateTimer = ag.reloadTimer + 0.25;
            this._broadcastTacticalCallout(ag, 'RELOADING', threatPos);
        }

        _decideNextState(ag, playerAlive, los, threatPos, distToThreat) {
            if (ag.isEvading && ag.evadeTimer > 0) {
                ag.state = 'evade_roll';
                return;
            }
            ag.isEvading = false;
            ag.isSliding = false;

            if (ag.isReloading) {
                ag.state = 'reload_cover';
                return;
            }

            const hasMemory = Boolean(threatPos && ag.memoryTimer > 0);
            const prof = ag.profile;
            const hpRatio = ag.hp / Math.max(1, ag.maxHp);

            if (!playerAlive || (!los && !hasMemory)) {
                this._assignCover(ag, null);
                ag.state = 'patrol';
                ag.isCrouching = false;
                ag.isPeeking = false;
                ag.isBlindFiring = false;
                ag.stateTimer = randRange(2.0, 3.8);
                return;
            }

            // 失去視線且殘彈偏低 -> 趁機縮回掩體換彈
            if (!los && ag.ammo <= 8) {
                this._startReload(ag, threatPos);
                return;
            }

            // 目標脫離視線但仍在記憶時間內：火力壓制角點、側翼包抄或推進搜索 LKP
            if (!los && hasMemory) {
                ag.isPeeking = false;
                ag.isBlindFiring = false;

                // 火力壓制組：對最後已知位置傾瀉壓制火力牽制玩家
                if ((ag.role === 'suppressor' || ag.role === 'anchor')
                    && ag.timeSinceLos < TACTICAL_AI_CONFIG.suppressDurationMax
                    && distToThreat <= TACTICAL_AI_CONFIG.firingRange
                    && ag.ammo > 9) {
                    ag.state = 'suppress';
                    ag.suppressTimer = randRange(1.3, 2.3);
                    ag.stateTimer = ag.suppressTimer;
                    ag.isCrouching = Math.random() < 0.55;
                    this._broadcastTacticalCallout(ag, 'SUPPRESSING', threatPos);
                    return;
                }

                // 包抄組：沿側翼路線高速迂迴突襲
                if (ag.role === 'flanker' || Math.random() < prof.flankAffinity * 0.85) {
                    this._assignCover(ag, null);
                    ag.state = 'flank';
                    ag.stateTimer = randRange(2.2, 3.8);
                    ag.isCrouching = false;
                    this._broadcastTacticalCallout(ag, 'FLANKING', threatPos);
                    return;
                }

                // 推進搜索最後已知位置（LKP）並預判路線
                ag.state = distToThreat < 4.5 ? 'search_sweep' : 'investigate';
                ag.stateTimer = randRange(2.0, 3.4);
                ag.isCrouching = false;
                this._broadcastTacticalCallout(ag, 'SEARCHING', threatPos);
                return;
            }

            // ================= 有直接視線（LOS）交戰決策 =================
            const roll = Math.random();

            // 1. 重傷或遭到高壓火力壓制 -> 搶佔空間掩體
            if (hpRatio <= 0.45 || (ag.suppressionLevel > 0.55 && roll < prof.coverAffinity)) {
                const cover = this._findBestCoverSpot(ag, threatPos, ag.suppressionLevel > 0.75);
                if (cover) {
                    this._assignCover(ag, cover);
                    ag.state = 'take_cover';
                    ag.stateTimer = randRange(1.8, 3.0);
                    ag.isCrouching = hpRatio <= 0.35;
                    return;
                }
            }

            // 2. 已在掩體後方 -> 進入掩體探頭點射 / 盲射 / 縮回循環
            if (ag.activeCover) {
                const dHide = Math.hypot(
                    ag.activeCover.hidePos.x - ag.soldier.position.x,
                    ag.activeCover.hidePos.z - ag.soldier.position.z
                );
                if (dHide < 2.8 && distToThreat > 5.2 && distToThreat < 36.0) {
                    ag.state = 'cover_peek';
                    ag.stateTimer = randRange(2.8, 4.8);
                    return;
                }
            }

            // 3. 戰術型／架槍型優先尋找能擋視線且有射界的掩體
            if (distToThreat > 8.0 && roll < prof.coverAffinity * 0.78) {
                const cover = this._findBestCoverSpot(ag, threatPos, false);
                if (cover) {
                    this._assignCover(ag, cover);
                    ag.state = 'take_cover';
                    ag.stateTimer = randRange(1.8, 3.0);
                    ag.isCrouching = false;
                    return;
                }
            }

            // 4. 包抄組在有隊友牽制時積極側翼迂迴
            if (ag.role === 'flanker' && distToThreat > 10.5 && roll < 0.65) {
                ag.state = 'flank';
                ag.stateTimer = randRange(1.8, 3.0);
                ag.isCrouching = false;
                ag.isPeeking = false;
                this._broadcastTacticalCallout(ag, 'FLANKING', threatPos);
                return;
            }

            // 5. 距離超出舒適射程 -> 戰術推進或側翼拉近
            if (distToThreat > prof.preferredDistMax + 3.0) {
                ag.state = (Math.random() < prof.flankAffinity) ? 'flank' : 'investigate';
                ag.stateTimer = randRange(1.6, 2.8);
                ag.isCrouching = false;
                ag.isPeeking = false;
                return;
            }

            // 6. 中遠距架槍穩射 vs 近中距 Gather-First 橫向併步對槍
            if (distToThreat >= 11.5 && Math.random() < prof.holdAffinity * 0.68) {
                ag.state = 'hold_angle';
                ag.stateTimer = randRange(0.95, 1.85);
                ag.isCrouching = Math.random() < prof.crouchPeekChance;
                ag.isPeeking = false;
                return;
            }

            ag.state = 'strafe_duel';
            ag.stateTimer = randRange(1.6, 3.0);
            ag.isCrouching = distToThreat > 13.5 && Math.random() < 0.22;
            ag.isPeeking = false;
            ag.strafeTimer = randRange(0.75, 1.50);
            ag.counterStrafePause = 0;
        }

        // =====================================================================
        // 射擊執行與 IK 後座力聯動
        // =====================================================================
        _emitEnemyFireEvent(ag, targetPos) {
            if (!EventBus) return;
            const sPos = ag.soldier && ag.soldier.position ? ag.soldier.position : null;
            const yaw = ag.soldier && typeof ag.soldier.yaw === 'number' ? ag.soldier.yaw : 0;
            const muzzlePos = sPos
                ? {
                    x: sPos.x - Math.sin(yaw) * 0.55,
                    y: (sPos.y || 0) + (ag.isCrouching ? 1.05 : 1.38),
                    z: sPos.z - Math.cos(yaw) * 0.55
                }
                : null;

            const evtName = Events.ENEMY_FIRE || Events.WEAPON_FIRE || 'enemy:fire';
            EventBus.emit(evtName, {
                enemyId: ag.id,
                shooterId: ag.id,
                enemy: ag.soldier,
                weaponId: 'M4A1',
                origin: muzzlePos,
                targetPos: targetPos,
                isBlindFire: Boolean(ag.isBlindFiring)
            });
        }

        _tryEnemyFire(ag, distToTarget, targetEyePos, isSuppressive) {
            if (ag.isReloading || ag.isEvading) return;
            if (ag.ammo <= 0) {
                this._startReload(ag, targetEyePos);
                return;
            }

            ag.ammo = Math.max(0, ag.ammo - 1);
            this._emitEnemyFireEvent(ag, targetEyePos);

            if (this.upperLowerIK && typeof this.upperLowerIK.triggerEnemyFireKick === 'function') {
                this.upperLowerIK.triggerEnemyFireKick(ag.id, ag.isBlindFiring ? 1.25 : 1.0);
            }

            // 純壓制射擊不憑空扣血，但對玩家施加鏡頭壓制感與火力聲響
            if (isSuppressive && !ag.isBlindFiring) {
                if (ag.ammo <= 0) this._startReload(ag, targetEyePos);
                return;
            }

            const isPlayerAiming = Boolean(GameState && typeof GameState.get === 'function' && GameState.get('weapons.isAiming', false));
            const isPlayerSliding = Boolean(GameState && typeof GameState.get === 'function' && GameState.get('player.isSliding', false));
            const isPlayerMoving = Boolean(GameState && typeof GameState.get === 'function' && GameState.get('player.isMoving', false));

            let chance = TACTICAL_AI_CONFIG.hitChanceBase;
            if (distToTarget <= TACTICAL_AI_CONFIG.closeCombatDist) {
                chance += TACTICAL_AI_CONFIG.hitChanceCloseBonus;
            } else if (distToTarget > TACTICAL_AI_CONFIG.mediumCombatDist) {
                chance -= TACTICAL_AI_CONFIG.hitChanceFarPenalty;
            }

            chance += clamp(ag.aimWarmup * 0.13, 0, 0.13);
            if (ag.isCrouching) chance += TACTICAL_AI_CONFIG.hitChanceCrouchBonus;
            if (!ag.isMoving || ag.counterStrafePause > 0) chance += TACTICAL_AI_CONFIG.hitChanceStandStillBonus;
            else chance -= TACTICAL_AI_CONFIG.hitChanceMovePenalty;

            if (ag.flinchTimer > 0) chance -= TACTICAL_AI_CONFIG.hitChanceFlinchPenalty;
            if (isPlayerAiming) chance -= TACTICAL_AI_CONFIG.hitChanceAdsPenalty;
            if (isPlayerSliding) chance -= TACTICAL_AI_CONFIG.hitChanceSlidePenalty;
            if (isPlayerMoving) chance -= TACTICAL_AI_CONFIG.hitChancePlayerMovePenalty;

            // 掩體盲射命中率大幅降低，主要用於近距離火力嚇阻
            if (ag.isBlindFiring) {
                chance *= TACTICAL_AI_CONFIG.hitChanceBlindFireMult;
            }

            chance = clamp(chance, 0.03, 0.68);

            if (Math.random() <= chance) {
                const tClose = clamp(distToTarget / TACTICAL_AI_CONFIG.closeCombatDist, 0, 1);
                const tFar = clamp(
                    (distToTarget - TACTICAL_AI_CONFIG.closeCombatDist) /
                    Math.max(1, TACTICAL_AI_CONFIG.firingRange - TACTICAL_AI_CONFIG.closeCombatDist),
                    0,
                    1
                );
                const rawDmg = distToTarget <= TACTICAL_AI_CONFIG.closeCombatDist
                    ? lerp(TACTICAL_AI_CONFIG.baseDamageClose, TACTICAL_AI_CONFIG.baseDamageMid, tClose)
                    : lerp(TACTICAL_AI_CONFIG.baseDamageMid, TACTICAL_AI_CONFIG.baseDamageFar, tFar);
                const dmg = Math.max(3, Math.round(rawDmg));

                if (EventBus && Events.PLAYER_DAMAGE) {
                    EventBus.emit(Events.PLAYER_DAMAGE, {
                        damage: dmg,
                        sourceId: ag.id,
                        sourcePos: ag.soldier && ag.soldier.position ? {
                            x: ag.soldier.position.x,
                            y: (ag.soldier.position.y || 0) + 1.35,
                            z: ag.soldier.position.z
                        } : null,
                        targetPos: targetEyePos
                    });
                }
            }

            if (ag.ammo <= 0) {
                this._startReload(ag, targetEyePos);
            }
        }

        // =====================================================================
        // 移動、步態分類與朝向控制（全面對接 27_enemy_upper_lower_ik v23）
        // =====================================================================
        _applyMovementAndOrientation(ag, threatPos, hasLos, dt) {
            const s = ag.soldier;
            if (!s || !s.position) return;

            const sPos = s.position;
            let moveX = 0;
            let moveZ = 0;
            let desiredSpeed = 0;
            let faceThreat = false;
            let useLateralShuffle = false;
            let gaitIntent = 'idle'; // 'idle' | 'walk' | 'run' | 'strafe' | 'slide'

            const curYaw = typeof s.yaw === 'number' ? s.yaw : 0;
            ag.isBlindFiring = false;
            ag.isSliding = false;

            if (ag.state === 'evade_roll' && ag.isEvading && ag.evadeTimer > 0) {
                // 手榴彈／高壓火力翻滾轉移（傳遞 isSliding 給 27 降低重心）
                ag.evadeTimer -= dt;
                ag.isSliding = true;
                ag.isCrouching = true;
                ag.isPeeking = false;
                moveX = ag.evadeDir.x;
                moveZ = ag.evadeDir.z;
                desiredSpeed = TACTICAL_AI_CONFIG.evadeRollSpeed;
                gaitIntent = 'slide';
                if (ag.evadeTimer <= 0) {
                    ag.isEvading = false;
                    ag.isSliding = false;
                    ag.state = ag.activeCover ? 'take_cover' : 'strafe_duel';
                    ag.stateTimer = randRange(1.4, 2.4);
                }
            } else if (ag.state === 'patrol') {
                ag.isPeeking = false;
                ag.isCrouching = false;

                if (ag.patrolPauseTimer > 0) {
                    ag.patrolPauseTimer -= dt;
                    ag.scanYawOffset += ag.scanDir * dt * 0.55;
                    if (Math.abs(ag.scanYawOffset) > 0.75) ag.scanDir *= -1;
                } else {
                    const pts = ag.waypoints || [];
                    if (pts.length > 0) {
                        const wp = pts[ag.waypointIdx % pts.length];
                        const dx = wp.x - sPos.x;
                        const dz = wp.z - sPos.z;
                        const dist = Math.hypot(dx, dz);
                        if (dist < 1.0) {
                            ag.waypointIdx = (ag.waypointIdx + 1) % pts.length;
                            ag.patrolPauseTimer = randRange(1.2, 2.6);
                            ag.scanYawOffset = 0;
                        } else {
                            const steered = this._steerAroundObstacles(sPos, dx / dist, dz / dist);
                            moveX = steered.x;
                            moveZ = steered.z;
                            desiredSpeed = TACTICAL_AI_CONFIG.patrolSpeed;
                            gaitIntent = 'walk';
                        }
                    }
                }
            } else if (ag.state === 'hold_angle') {
                faceThreat = Boolean(threatPos);
                desiredSpeed = 0;
                ag.isPeeking = false;
                gaitIntent = 'idle';
            } else if (ag.state === 'reload_cover') {
                ag.isPeeking = false;
                ag.isCrouching = true;
                if (ag.activeCover) {
                    const dx = ag.activeCover.hidePos.x - sPos.x;
                    const dz = ag.activeCover.hidePos.z - sPos.z;
                    const dist = Math.hypot(dx, dz);
                    if (dist > 0.45) {
                        const steered = this._steerAroundObstacles(sPos, dx / dist, dz / dist);
                        moveX = steered.x;
                        moveZ = steered.z;
                        const sprintToCover = dist > 3.2 && !hasLos;
                        desiredSpeed = sprintToCover
                            ? TACTICAL_AI_CONFIG.retreatSpeed
                            : TACTICAL_AI_CONFIG.crouchShuffleSpeed;
                        faceThreat = !sprintToCover && Boolean(threatPos);
                        useLateralShuffle = faceThreat;
                        gaitIntent = sprintToCover ? 'run' : (useLateralShuffle ? 'strafe' : 'walk');
                    } else {
                        faceThreat = Boolean(threatPos);
                        desiredSpeed = 0;
                        gaitIntent = 'idle';
                    }
                } else if (threatPos) {
                    const dx = sPos.x - threatPos.x;
                    const dz = sPos.z - threatPos.z;
                    const dist = Math.hypot(dx, dz) || 1;
                    const rx = -dz / dist;
                    const rz = dx / dist;
                    const mx = (dx / dist) * 0.55 + rx * ag.strafeDir * 0.82;
                    const mz = (dz / dist) * 0.55 + rz * ag.strafeDir * 0.82;
                    const mlen = Math.hypot(mx, mz) || 1;
                    moveX = mx / mlen;
                    moveZ = mz / mlen;
                    desiredSpeed = TACTICAL_AI_CONFIG.crouchShuffleSpeed;
                    faceThreat = true;
                    useLateralShuffle = true;
                    gaitIntent = 'strafe';
                }
            } else if (ag.state === 'take_cover') {
                ag.isPeeking = false;
                if (ag.activeCover) {
                    const dx = ag.activeCover.hidePos.x - sPos.x;
                    const dz = ag.activeCover.hidePos.z - sPos.z;
                    const dist = Math.hypot(dx, dz);
                    if (dist <= 0.65) {
                        ag.state = 'cover_peek';
                        ag.peekPhase = 'hidden';
                        ag.peekPhaseTimer = randRange(0.45, 0.95);
                        ag.stateTimer = randRange(2.8, 4.8);
                        faceThreat = Boolean(threatPos);
                        desiredSpeed = 0;
                        gaitIntent = 'idle';
                    } else {
                        const steered = this._steerAroundObstacles(sPos, dx / dist, dz / dist);
                        moveX = steered.x;
                        moveZ = steered.z;
                        const nearCover = dist < 3.6 && hasLos;
                        faceThreat = nearCover;
                        useLateralShuffle = nearCover;
                        if (nearCover) {
                            desiredSpeed = TACTICAL_AI_CONFIG.strafeShuffleSpeed;
                            gaitIntent = 'strafe';
                        } else if (ag.isCrouching) {
                            desiredSpeed = TACTICAL_AI_CONFIG.crouchShuffleSpeed;
                            gaitIntent = 'walk';
                        } else {
                            // 遠距衝向掩體 -> 低姿持槍衝刺
                            desiredSpeed = TACTICAL_AI_CONFIG.retreatSpeed;
                            gaitIntent = 'run';
                        }
                    }
                } else {
                    ag.state = 'strafe_duel';
                }
            } else if (ag.state === 'cover_peek') {
                faceThreat = Boolean(threatPos);
                if (!ag.activeCover) {
                    ag.state = 'strafe_duel';
                } else {
                    ag.peekPhaseTimer -= dt;
                    if (ag.peekPhaseTimer <= 0) {
                        if (ag.peekPhase === 'hidden') {
                            // 若正遭猛烈火力壓制且敵人在中近距，有機率執行「掩體盲射」而非完全探身
                            const distThreat = threatPos ? Math.hypot(threatPos.x - sPos.x, threatPos.z - sPos.z) : 99;
                            if (ag.suppressionLevel > 0.58 && distThreat < 20.0 && Math.random() < 0.42) {
                                ag.peekPhase = 'blind_fire';
                                ag.peekPhaseTimer = randRange(0.75, 1.25);
                            } else {
                                ag.peekPhase = 'peeking';
                                ag.peekPhaseTimer = randRange(0.95, 1.55);
                                if (ag.activeCover.hasBothAngles && Math.random() < 0.38) {
                                    ag.peekSide *= -1;
                                }
                            }
                        } else {
                            ag.peekPhase = 'hidden';
                            ag.peekPhaseTimer = randRange(0.75, 1.45);
                        }
                    }

                    const isPeekingOut = ag.peekPhase === 'peeking';
                    ag.isPeeking = isPeekingOut;
                    ag.isBlindFiring = ag.peekPhase === 'blind_fire';

                    const targetPt = isPeekingOut
                        ? (ag.peekSide >= 0 ? ag.activeCover.rightPeekPos : ag.activeCover.leftPeekPos)
                        : ag.activeCover.hidePos;

                    ag.isCrouching = !isPeekingOut
                        ? true
                        : (ag.activeCover.isLowCover ? false : ag.isCrouching);

                    const dx = targetPt.x - sPos.x;
                    const dz = targetPt.z - sPos.z;
                    const dist = Math.hypot(dx, dz);
                    if (dist > 0.22) {
                        moveX = dx / dist;
                        moveZ = dz / dist;
                        desiredSpeed = ag.isCrouching
                            ? TACTICAL_AI_CONFIG.crouchShuffleSpeed
                            : TACTICAL_AI_CONFIG.strafeShuffleSpeed;
                        useLateralShuffle = true;
                        gaitIntent = 'strafe';
                    } else {
                        desiredSpeed = 0;
                        gaitIntent = 'idle';
                    }
                }
            } else if (ag.state === 'strafe_duel') {
                faceThreat = Boolean(threatPos);
                ag.isPeeking = false;

                if (threatPos) {
                    if (ag.counterStrafePause > 0) {
                        ag.counterStrafePause -= dt;
                        desiredSpeed = 0;
                        gaitIntent = 'idle';
                    } else {
                        ag.strafeTimer -= dt;
                        if (ag.strafeTimer <= 0) {
                            ag.strafeDir *= -1;
                            ag.flankDir = ag.strafeDir;
                            ag.strafeTimer = randRange(0.78, 1.55);
                            if (Math.random() < 0.45) {
                                ag.counterStrafePause = randRange(0.18, 0.34);
                            }
                        }

                        const toTX = threatPos.x - sPos.x;
                        const toTZ = threatPos.z - sPos.z;
                        const dist = Math.hypot(toTX, toTZ) || 1;
                        const dirX = toTX / dist;
                        const dirZ = toTZ / dist;
                        const rightX = -dirZ;
                        const rightZ = dirX;

                        let radialBias = 0;
                        if (dist < ag.profile.preferredDistMin) radialBias = -0.26;
                        else if (dist > ag.profile.preferredDistMax) radialBias = 0.26;

                        let rawX = rightX * ag.strafeDir + dirX * radialBias;
                        let rawZ = rightZ * ag.strafeDir + dirZ * radialBias;
                        const rlen = Math.hypot(rawX, rawZ) || 1;
                        rawX /= rlen;
                        rawZ /= rlen;

                        if (this._isPointBlockedByCover(sPos.x + rawX * 1.15, sPos.z + rawZ * 1.15, 0.50)) {
                            ag.strafeDir *= -1;
                            ag.flankDir = ag.strafeDir;
                            rawX = rightX * ag.strafeDir + dirX * radialBias;
                            rawZ = rightZ * ag.strafeDir + dirZ * radialBias;
                            const nlen = Math.hypot(rawX, rawZ) || 1;
                            rawX /= nlen;
                            rawZ /= nlen;
                        }

                        moveX = rawX;
                        moveZ = rawZ;
                        desiredSpeed = ag.isCrouching
                            ? TACTICAL_AI_CONFIG.crouchShuffleSpeed
                            : TACTICAL_AI_CONFIG.strafeShuffleSpeed;
                        useLateralShuffle = true;
                        gaitIntent = 'strafe';
                    }
                }
            } else if (ag.state === 'suppress') {
                faceThreat = Boolean(threatPos);
                ag.isPeeking = false;
                if (threatPos) {
                    const toTX = threatPos.x - sPos.x;
                    const toTZ = threatPos.z - sPos.z;
                    const dist = Math.hypot(toTX, toTZ) || 1;
                    const rightX = -toTZ / dist;
                    const rightZ = toTX / dist;
                    moveX = rightX * ag.strafeDir;
                    moveZ = rightZ * ag.strafeDir;
                    desiredSpeed = 1.25;
                    useLateralShuffle = true;
                    gaitIntent = 'strafe';
                }
            } else if (ag.state === 'flank') {
                ag.isPeeking = false;
                ag.isCrouching = false;
                if (threatPos) {
                    const toTX = threatPos.x - sPos.x;
                    const toTZ = threatPos.z - sPos.z;
                    const dist = Math.hypot(toTX, toTZ) || 1;
                    const dirX = toTX / dist;
                    const dirZ = toTZ / dist;
                    const rightX = -dirZ;
                    const rightZ = dirX;

                    const forwardWeight = dist > 13.0 ? 0.52 : 0.22;
                    const lateralWeight = 0.85;
                    let rawX = dirX * forwardWeight + rightX * ag.flankDir * lateralWeight;
                    let rawZ = dirZ * forwardWeight + rightZ * ag.flankDir * lateralWeight;
                    const rlen = Math.hypot(rawX, rawZ) || 1;
                    const steered = this._steerAroundObstacles(sPos, rawX / rlen, rawZ / rlen);

                    moveX = steered.x;
                    moveZ = steered.z;

                    // 側翼建立直接視線且進入近中距 -> 切為面敵橫移併步開火；視線外 -> 低姿持槍衝刺繞側
                    const engageFlank = hasLos && dist < 16.0;
                    faceThreat = engageFlank;
                    useLateralShuffle = engageFlank;
                    if (engageFlank) {
                        desiredSpeed = TACTICAL_AI_CONFIG.strafeShuffleSpeed;
                        gaitIntent = 'strafe';
                    } else {
                        desiredSpeed = TACTICAL_AI_CONFIG.flankSprintSpeed;
                        gaitIntent = 'run';
                    }
                }
            } else if (ag.state === 'investigate') {
                ag.isPeeking = false;
                if (threatPos) {
                    // 預判玩家脫離視線後的移動路線（LKP + 速度外推）
                    const leadTime = clamp(ag.timeSinceLos * 0.45, 0.25, 1.15);
                    const targetX = threatPos.x + this._squadLastKnownVel.x * leadTime;
                    const targetZ = threatPos.z + this._squadLastKnownVel.z * leadTime;
                    const dx = targetX - sPos.x;
                    const dz = targetZ - sPos.z;
                    const dist = Math.hypot(dx, dz);

                    if (dist > 1.8) {
                        const steered = this._steerAroundObstacles(sPos, dx / dist, dz / dist);
                        moveX = steered.x;
                        moveZ = steered.z;
                        // 靠近角點（< 7.5m）或已看到敵人時轉為端槍戒備戰術走路清角；遠距則低姿快跑推進
                        const clearingCorner = dist < 7.5 || hasLos;
                        faceThreat = clearingCorner;
                        useLateralShuffle = false;
                        if (clearingCorner) {
                            desiredSpeed = TACTICAL_AI_CONFIG.investigateSpeed;
                            gaitIntent = 'walk';
                        } else {
                            desiredSpeed = TACTICAL_AI_CONFIG.advanceSpeed;
                            gaitIntent = 'run';
                        }
                    } else {
                        ag.state = 'search_sweep';
                        ag.stateTimer = TACTICAL_AI_CONFIG.searchSweepDuration;
                        ag.searchSweepPhase = 0;
                        faceThreat = true;
                        desiredSpeed = 0;
                        gaitIntent = 'idle';
                    }
                }
            } else if (ag.state === 'search_sweep') {
                // 到達 LKP 後左右扇形警戒搜索
                ag.isPeeking = false;
                ag.isCrouching = false;
                ag.searchSweepPhase += dt * 1.4;
                desiredSpeed = 0;
                gaitIntent = 'idle';
                faceThreat = Boolean(threatPos);
            }

            // 計算目標朝向（平滑轉身，近距交火或受擊反應更快）
            let desiredYaw = curYaw;
            if (ag.state === 'search_sweep') {
                const baseLook = threatPos
                    ? Math.atan2(-(threatPos.x - sPos.x), -(threatPos.z - sPos.z))
                    : curYaw;
                desiredYaw = baseLook + Math.sin(ag.searchSweepPhase) * 0.85;
            } else if (faceThreat && threatPos) {
                desiredYaw = Math.atan2(-(threatPos.x - sPos.x), -(threatPos.z - sPos.z));
            } else if (desiredSpeed > 0.1) {
                desiredYaw = Math.atan2(-moveX, -moveZ);
            } else if (ag.state === 'patrol' && ag.patrolPauseTimer > 0) {
                desiredYaw = curYaw + ag.scanYawOffset * dt * 2.5;
            }

            const diffYaw = normalizeAngleRad(desiredYaw - curYaw);
            const turnRate = (faceThreat || ag.flinchTimer > 0) ? 10.8 : 6.4;
            s.yaw = curYaw + clamp(diffYaw, -turnRate * dt, turnRate * dt);

            const vx = moveX * desiredSpeed;
            const vz = moveZ * desiredSpeed;

            sPos.x += vx * dt;
            sPos.z += vz * dt;

            const fwdX = -Math.sin(s.yaw);
            const fwdZ = -Math.cos(s.yaw);
            const rightX = Math.cos(s.yaw);
            const rightZ = -Math.sin(s.yaw);
            const forwardSpeed = vx * fwdX + vz * fwdZ;
            const rightSpeed = vx * rightX + vz * rightZ;

            const actualSpeed = Math.hypot(vx, vz);
            const isMoving = actualSpeed > 0.10 || ag.isSliding;

            // 精準分類步態旗標（完全對應 27_enemy_upper_lower_ik v23 的 _classifyLocomotion）
            const isStrafing = isMoving && !ag.isSliding && (
                (gaitIntent === 'strafe' && Math.abs(rightSpeed) >= 0.16) ||
                (useLateralShuffle && Math.abs(rightSpeed) >= 0.18) ||
                (Math.abs(rightSpeed) >= 0.22 && Math.abs(rightSpeed) >= Math.abs(forwardSpeed) * 0.65)
            );

            const isRunning = isMoving && !isStrafing && !ag.isCrouching && !ag.isSliding && gaitIntent === 'run';
            const isWalking = isMoving && !isStrafing && !isRunning && !ag.isSliding;

            ag.speed = actualSpeed;
            ag.forwardSpeed = forwardSpeed;
            ag.rightSpeed = rightSpeed;
            ag.isMoving = isMoving;
            ag.isWalking = isWalking;
            ag.isRunning = isRunning;
            ag.isSprinting = isRunning;
            ag.isStrafing = isStrafing;
            ag.velocity = { x: vx, y: 0, z: vz };

            // 同步寫回 soldier 物件供 27_enemy_upper_lower_ik (23) 與 37_main_bootstrap 讀取
            s.velocity = ag.velocity;
            s.moveSpeed = actualSpeed;
            s.forwardSpeed = forwardSpeed;
            s.rightSpeed = rightSpeed;
            s.isMoving = isMoving;
            s.isWalking = isWalking;
            s.isRunning = isRunning;
            s.isSprinting = isRunning;
            s.isStrafing = isStrafing;
            s.isCrouching = ag.isCrouching;
            s.isSliding = ag.isSliding;
            s.isPeeking = ag.isPeeking;
            s.peekSide = ag.peekSide;
            s.isReloading = ag.isReloading;
            s.handSignal = ag.handSignal;
        }

        // =====================================================================
        // 主模擬迴圈
        // =====================================================================
        update(deltaTime, playerCtx) {
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') {
                return;
            }

            this._coverRefreshTimer -= dt;
            if (this._coverRefreshTimer <= 0 || this._coverBoxes.length === 0) {
                this._refreshCoverCache();
            }

            // 更新危險區（手榴彈）計時
            if (this._incomingDangerZones.length > 0) {
                const nextZones = [];
                for (let i = 0; i < this._incomingDangerZones.length; i = i + 1) {
                    const z = this._incomingDangerZones[i];
                    z.timer -= dt;
                    if (z.timer > 0) nextZones.push(z);
                }
                this._incomingDangerZones = nextZones;
            }

            const pPos = playerCtx && playerCtx.position ? playerCtx.position : { x: 0, y: 0, z: 24 };
            const pEye = playerCtx && playerCtx.eyePosition
                ? playerCtx.eyePosition
                : { x: pPos.x, y: (pPos.y || 0) + 1.6, z: pPos.z };
            const playerAlive = playerCtx && typeof playerCtx.alive === 'boolean' ? playerCtx.alive : true;

            if (this._lastPlayerPos && dt > 0.001) {
                const rawVx = clamp((pPos.x - this._lastPlayerPos.x) / dt, -10, 10);
                const rawVz = clamp((pPos.z - this._lastPlayerPos.z) / dt, -10, 10);
                this._playerEstVel.x = lerp(this._playerEstVel.x, rawVx, clamp(dt * 8, 0, 1));
                this._playerEstVel.z = lerp(this._playerEstVel.z, rawVz, clamp(dt * 8, 0, 1));
            }
            this._lastPlayerPos = { x: pPos.x, y: pPos.y || 0, z: pPos.z };

            // 更新小隊投擲物飛行與引爆
            this._updateAiThrowables(dt, playerAlive ? pPos : null);

            // 檢查玩家高速奔跑腳步聲（近距離聲學感知）
            const isPlayerSprinting = Boolean(
                (playerCtx && playerCtx.isSprinting) ||
                (GameState && typeof GameState.get === 'function' && GameState.get('player.isSprinting', false))
            );
            if (playerAlive && isPlayerSprinting) {
                this._alertNearbyAgents(pPos, TACTICAL_AI_CONFIG.footstepAudioRange, false, 1.35);
            }

            const stealthMult = this._getPlayerStealthMultiplier(playerCtx);

            const soldiers = this.soldierManager.getAllSoldiers();
            const activeAgents = [];

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s || !s.alive || !s.position) continue;
                let ag = this._agents.get(s.id);
                if (!ag) {
                    ag = this.registerAgent(s, TACTICAL_AI_CONFIG.defaultHp);
                }
                if (ag && ag.hp > 0) {
                    activeAgents.push(ag);
                }
            }

            this._updateSquadTactics(activeAgents, dt, playerAlive, pPos);

            for (let i = 0; i < activeAgents.length; i = i + 1) {
                const ag = activeAgents[i];
                const s = ag.soldier;

                // 狀態計時器衰減
                if (ag.flinchTimer > 0) ag.flinchTimer = Math.max(0, ag.flinchTimer - dt);
                if (ag.underFireTimer > 0) ag.underFireTimer = Math.max(0, ag.underFireTimer - dt);
                if (ag.suppressionLevel > 0) ag.suppressionLevel = Math.max(0, ag.suppressionLevel - dt * 0.24);
                if (ag.evadeCooldown > 0) ag.evadeCooldown = Math.max(0, ag.evadeCooldown - dt);
                if (ag.handSignalTimer > 0) {
                    ag.handSignalTimer = Math.max(0, ag.handSignalTimer - dt);
                    if (ag.handSignalTimer <= 0) ag.handSignal = null;
                }
                if (ag.recentHitResetTimer > 0) {
                    ag.recentHitResetTimer -= dt;
                    if (ag.recentHitResetTimer <= 0) ag.recentHitsCount = 0;
                }

                // 換彈計時
                if (ag.isReloading) {
                    ag.reloadTimer -= dt;
                    if (ag.reloadTimer <= 0) {
                        ag.isReloading = false;
                        ag.ammo = ag.maxAmmo;
                        ag.stateTimer = 0;
                    }
                }

                const distToPlayer = Math.hypot(pPos.x - s.position.x, pPos.z - s.position.z);
                const eyeFrom = {
                    x: s.position.x,
                    y: (s.position.y || 0) + (ag.isCrouching ? 1.12 : 1.52),
                    z: s.position.z
                };

                const alerted = ag.awareness > 0.25 || Boolean(ag.lastKnownPlayerPos);
                // 嚴格限制 40 公尺內才進行視覺與射線判定
                const inRange = playerAlive && distToPlayer <= TACTICAL_AI_CONFIG.maxVisionRange;
                const vis = inRange ? this._checkVision(s, pEye, alerted, stealthMult) : { inFov: false, isCore: false, detectionWeight: 0 };
                const los = (inRange && vis.inFov) ? this._checkLineOfSight(eyeFrom, pEye) : false;

                ag.hadLineOfSightLastFrame = ag.hasLineOfSight;
                ag.hasLineOfSight = los;
                ag.inCoreVision = Boolean(los && vis.isCore);

                if (los) {
                    const distFactor = clamp(1.38 - distToPlayer / TACTICAL_AI_CONFIG.maxVisionRange, 0.45, 1.38);
                    const coreBoost = vis.isCore ? 1.45 : 0.72;
                    ag.awareness = clamp(ag.awareness + dt * 3.1 * vis.detectionWeight * distFactor * coreBoost, 0, 1);
                    ag.timeSinceLos = 0;
                    // 僅在親眼看見玩家時更新最後出現點（LKP）
                    ag.lastKnownPlayerPos = { x: pPos.x, y: pPos.y || 0, z: pPos.z };
                    ag.lastSeenPlayerVel = { x: this._playerEstVel.x, z: this._playerEstVel.z };
                    ag.memoryTimer = TACTICAL_AI_CONFIG.memoryDuration;
                    ag.aimTarget = { x: pEye.x, y: pEye.y, z: pEye.z };

                    // 排隊小隊無線電報點（僅通報發現當下的最後位置）
                    if (!this._squadCalloutPending) {
                        this._squadCalloutPending = {
                            pos: { x: pPos.x, y: pPos.y || 0, z: pPos.z },
                            vel: { x: this._playerEstVel.x, z: this._playerEstVel.z },
                            timer: randRange(TACTICAL_AI_CONFIG.squadCalloutDelayMin, TACTICAL_AI_CONFIG.squadCalloutDelayMax)
                        };
                    }

                    if (!ag.hasAcquiredTarget) {
                        const lockSpeed = vis.isCore ? 1.15 : 0.65;
                        ag.acquireTimer -= dt * lockSpeed * (0.75 + 0.45 * vis.detectionWeight);
                        if (ag.acquireTimer <= 0) {
                            ag.hasAcquiredTarget = true;
                            ag.aimWarmup = 0;
                        }
                    } else {
                        ag.aimWarmup = clamp(ag.aimWarmup + dt * (vis.isCore ? 0.92 : 0.55), 0, 1);
                    }

                    // 首次發現目標：發出無線電接敵語音與指向手勢並立即切入戰鬥
                    if (!ag.hadLineOfSightLastFrame && (ag.state === 'patrol' || ag.state === 'investigate' || ag.state === 'search_sweep')) {
                        ag.stateTimer = Math.min(ag.stateTimer, 0.10);
                        this._broadcastTacticalCallout(ag, 'CONTACT', pPos);
                    }
                } else {
                    // 玩家躲進掩體或超出 40m：立即失去直接目標，絕不更新玩家即時座標
                    ag.timeSinceLos += dt;
                    ag.hasAcquiredTarget = false;
                    ag.aimWarmup = Math.max(0, ag.aimWarmup - dt * 1.65);

                    const isQuickRepeek = ag.state === 'cover_peek' || ag.timeSinceLos < 2.2;
                    const baseDelay = isQuickRepeek
                        ? randRange(TACTICAL_AI_CONFIG.repeekReactionMin, TACTICAL_AI_CONFIG.repeekReactionMax)
                        : randRange(TACTICAL_AI_CONFIG.reactionDelayMin, TACTICAL_AI_CONFIG.reactionDelayMax);
                    ag.acquireTimer = baseDelay + (vis.inFov && !vis.isCore ? TACTICAL_AI_CONFIG.peripheralReactionBonus : 0);

                    if (ag.memoryTimer > 0) {
                        ag.memoryTimer = Math.max(0, ag.memoryTimer - dt);
                        if (ag.memoryTimer <= 0) {
                            ag.lastKnownPlayerPos = null;
                        }
                    }

                    // 僅接收 40 公尺內隊友的最後目擊點（LKP），超出 40m 的 AI 不會被全圖喚醒
                    if (!ag.lastKnownPlayerPos && this._squadLastKnownPos && this._squadMemoryTimer > 0) {
                        const distToSquadLkp = Math.hypot(
                            this._squadLastKnownPos.x - s.position.x,
                            this._squadLastKnownPos.z - s.position.z
                        );
                        if (distToSquadLkp <= TACTICAL_AI_CONFIG.maxVisionRange) {
                            ag.lastKnownPlayerPos = {
                                x: this._squadLastKnownPos.x,
                                y: this._squadLastKnownPos.y,
                                z: this._squadLastKnownPos.z
                            };
                            ag.memoryTimer = this._squadMemoryTimer;
                            ag.awareness = Math.max(ag.awareness, 0.62);
                        }
                    }

                    // 失去視線後，準星只停留在「最後出現的點（LKP）」，若無記憶則為 null
                    ag.aimTarget = ag.lastKnownPlayerPos
                        ? { x: ag.lastKnownPlayerPos.x, y: (ag.lastKnownPlayerPos.y || 0) + 1.35, z: ag.lastKnownPlayerPos.z }
                        : null;

                    ag.awareness = Math.max(0, ag.awareness - dt * 0.12);
                }

                const activeThreatPos = los ? pPos : (ag.lastKnownPlayerPos || null);
                const distToThreat = activeThreatPos
                    ? Math.hypot(activeThreatPos.x - s.position.x, activeThreatPos.z - s.position.z)
                    : Infinity;

                ag.stateTimer -= dt;
                if (ag.stateTimer <= 0) {
                    this._decideNextState(ag, playerAlive, los, activeThreatPos, distToThreat);
                }

                this._applyMovementAndOrientation(ag, activeThreatPos, los, dt);

                // 開火判斷：全速低姿衝刺（isRunning）與翻滾（isEvading）期間不開火，確保動作與射擊節奏自然
                const canDirectFire = playerAlive && los && ag.hasAcquiredTarget && !ag.isReloading
                    && !ag.isRunning && !ag.isEvading
                    && distToPlayer <= TACTICAL_AI_CONFIG.firingRange
                    && !(ag.state === 'cover_peek' && ag.peekPhase === 'hidden');

                const canBlindOrSuppressFire = playerAlive && !ag.isReloading && !ag.isRunning && !ag.isEvading
                    && activeThreatPos && distToThreat <= TACTICAL_AI_CONFIG.firingRange
                    && (ag.state === 'suppress' || ag.isBlindFiring);

                if (canDirectFire || canBlindOrSuppressFire) {
                    ag.fireTimer -= dt;
                    if (ag.fireTimer <= 0) {
                        const aimPt = canDirectFire ? pEye : ag.aimTarget;
                        const distForShot = canDirectFire ? distToPlayer : distToThreat;
                        const isSuppressOnly = !canDirectFire && !ag.isBlindFiring;
                        this._tryEnemyFire(ag, distForShot, aimPt, isSuppressOnly);

                        if (ag.burstRemaining > 1) {
                            ag.burstRemaining -= 1;
                            ag.fireTimer = TACTICAL_AI_CONFIG.shotIntervalBase
                                + Math.random() * TACTICAL_AI_CONFIG.shotIntervalJitter;
                        } else {
                            if (distForShot <= TACTICAL_AI_CONFIG.closeCombatDist) {
                                ag.burstRemaining = 3 + Math.floor(Math.random() * 3);
                                ag.fireTimer = TACTICAL_AI_CONFIG.burstCooldownClose + Math.random() * 0.28;
                            } else if (distForShot <= TACTICAL_AI_CONFIG.mediumCombatDist) {
                                ag.burstRemaining = 2 + Math.floor(Math.random() * 3);
                                ag.fireTimer = TACTICAL_AI_CONFIG.burstCooldownMid + Math.random() * 0.38;
                            } else {
                                ag.burstRemaining = 1 + Math.floor(Math.random() * 2);
                                ag.fireTimer = TACTICAL_AI_CONFIG.burstCooldownFar + Math.random() * 0.42;
                            }
                        }
                    }
                } else {
                    ag.burstRemaining = 0;
                    ag.fireTimer = Math.max(ag.fireTimer, 0.14);
                }
            }
        }

        clearAgents() {
            this._agents.clear();
            this._claimedCoverMap.clear();
            this._squadLastKnownPos = null;
            this._squadLastKnownVel = { x: 0, z: 0 };
            this._squadMemoryTimer = 0;
            this._squadCalloutPending = null;
            this._lastPlayerPos = null;
            this._squadThrowableCooldown = 4.0;
            this._radioGlobalCooldown = 0;
            this._incomingDangerZones = [];

            if (this._activeAiThrowables.length > 0) {
                for (let i = 0; i < this._activeAiThrowables.length; i = i + 1) {
                    const t = this._activeAiThrowables[i];
                    if (this._throwableGroup && t.mesh) {
                        this._throwableGroup.remove(t.mesh);
                        if (t.mesh.geometry) t.mesh.geometry.dispose();
                        if (t.mesh.material) t.mesh.material.dispose();
                    }
                }
                this._activeAiThrowables = [];
            }
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.clearAgents();
            this.initialized = false;
        }
    }

    const enemyTacticalAIInstance = new EnemyTacticalAI();

    const moduleExport = {
        EnemyTacticalAIClass: EnemyTacticalAI,
        instance: enemyTacticalAIInstance,
        TACTICAL_AI_CONFIG: TACTICAL_AI_CONFIG,
        RADIO_CALLOUTS: RADIO_CALLOUTS
    };

    TacticalWarfare.EnemyTacticalAI = enemyTacticalAIInstance;
    TacticalWarfare.registerModule('30_enemy_tactical_ai', moduleExport);
})(window);
