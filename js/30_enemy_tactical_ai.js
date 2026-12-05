(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('30_enemy_tactical_ai.js must load after 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const TACTICAL_AI_CONFIG = Object.freeze({
        defaultHp: 100,

        // 感知與戰場記憶
        detectionRange: 50.0,
        firingRange: 38.0,
        closeCombatDist: 10.5,
        mediumCombatDist: 23.0,
        fovHalfAngleRad: (68 * Math.PI) / 180,
        alertedFovHalfAngleRad: (118 * Math.PI) / 180,
        peripheralRadius: 4.5,
        memoryDuration: 9.5,
        squadCalloutDelayMin: 0.25,
        squadCalloutDelayMax: 0.50,

        // 擬真反應與射擊節奏
        reactionDelayMin: 0.22,
        reactionDelayMax: 0.45,
        repeekReactionMin: 0.12,
        repeekReactionMax: 0.24,
        magazineSize: 30,
        reloadDuration: 2.15,
        shotIntervalBase: 0.125,
        shotIntervalJitter: 0.055,
        burstCooldownClose: 0.58,
        burstCooldownMid: 0.88,
        burstCooldownFar: 1.25,
        suppressDurationMax: 2.6,

        // 傷害與命中率模型
        baseDamageClose: 14,
        baseDamageMid: 10,
        baseDamageFar: 6,
        hitChanceBase: 0.40,
        hitChanceCloseBonus: 0.16,
        hitChanceFarPenalty: 0.18,
        hitChanceCrouchBonus: 0.07,
        hitChanceStandStillBonus: 0.06,
        hitChanceMovePenalty: 0.10,
        hitChanceFlinchPenalty: 0.18,
        hitChanceAdsPenalty: 0.12,
        hitChanceSlidePenalty: 0.22,
        hitChancePlayerMovePenalty: 0.06,

        // 真人移動速度分層
        patrolSpeed: 1.65,
        investigateSpeed: 2.25,
        advanceSpeed: 3.25,
        flankSprintSpeed: 3.85,
        retreatSpeed: 3.35,
        strafeShuffleSpeed: 2.55,
        crouchShuffleSpeed: 1.80,

        // 掩體掃描設定
        coverRefreshInterval: 2.0,
        coverSearchMinDist: 1.8,
        coverSearchMaxDist: 17.5,
        coverStandOff: 0.92,
        coverPeekOutOffset: 1.15
    });

    const PERSONALITIES = Object.freeze({
        aggressor: Object.freeze({
            preferredDistMin: 6.5,
            preferredDistMax: 13.5,
            coverAffinity: 0.35,
            flankAffinity: 0.55,
            holdAffinity: 0.22,
            strafeAggression: 0.78,
            crouchPeekChance: 0.28
        }),
        tactician: Object.freeze({
            preferredDistMin: 11.0,
            preferredDistMax: 20.5,
            coverAffinity: 0.72,
            flankAffinity: 0.42,
            holdAffinity: 0.48,
            strafeAggression: 0.55,
            crouchPeekChance: 0.52
        }),
        flanker: Object.freeze({
            preferredDistMin: 8.5,
            preferredDistMax: 16.5,
            coverAffinity: 0.48,
            flankAffinity: 0.85,
            holdAffinity: 0.25,
            strafeAggression: 0.65,
            crouchPeekChance: 0.35
        }),
        anchor: Object.freeze({
            preferredDistMin: 16.0,
            preferredDistMax: 28.0,
            coverAffinity: 0.84,
            flankAffinity: 0.18,
            holdAffinity: 0.74,
            strafeAggression: 0.35,
            crouchPeekChance: 0.68
        })
    });

    const PERSONALITY_ORDER = ['tactician', 'flanker', 'aggressor', 'anchor'];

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

            // 小隊共享戰術情報（帶真人報點延遲）
            this._squadLastKnownPos = null;
            this._squadLastKnownVel = { x: 0, z: 0 };
            this._squadMemoryTimer = 0;
            this._squadCalloutPending = null;
            this._lastPlayerPos = null;
            this._playerEstVel = { x: 0, z: 0 };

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
                        this.applyExplosionDamage(
                            payload.position,
                            payload.radius || 8.5,
                            payload.damage || 160
                        );
                        this._alertNearbyAgents(payload.position, 55.0, true);
                    })
                );
            }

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
                        if (origin) {
                            this._alertNearbyAgents(origin, 46.0, false);
                        }
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this.clearAgents();
                        this._coverRefreshTimer = 0;
                    })
                );
            }
        }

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
                if (w < 0.45 || d < 0.45 || w > 30 || d > 30 || h < 0.85) return;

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

        _isSightBlockedByBoxes(ax, az, bx, bz) {
            for (let i = 0; i < this._coverBoxes.length; i = i + 1) {
                const box = this._coverBoxes[i];
                if (box.height < 1.05) continue;
                if (segmentIntersectsBox2D(ax, az, bx, bz, box)) return true;
            }
            return false;
        }

        _alertNearbyAgents(soundPos, radius, isExplosion) {
            const rSq = radius * radius;
            this._agents.forEach((ag) => {
                if (!ag || ag.hp <= 0 || !ag.soldier || !ag.soldier.alive || !ag.soldier.position) return;
                const dSq = horizontalDistSq(ag.soldier.position, soundPos);
                if (dSq > rSq) return;

                ag.awareness = clamp(ag.awareness + (isExplosion ? 0.9 : 0.55), 0, 1);
                ag.underFireTimer = Math.max(ag.underFireTimer, isExplosion ? 2.4 : 0.9);

                if (!ag.hasLineOfSight) {
                    // 聲音定位帶一點真人誤差，不直接鎖死精確座標
                    const dist = Math.sqrt(dSq);
                    const jitter = clamp(dist * 0.08, 0.5, 2.8);
                    ag.lastKnownPlayerPos = {
                        x: soundPos.x + randRange(-jitter, jitter),
                        y: soundPos.y || 0,
                        z: soundPos.z + randRange(-jitter, jitter)
                    };
                    ag.memoryTimer = Math.max(ag.memoryTimer, TACTICAL_AI_CONFIG.memoryDuration * 0.78);

                    if (ag.state === 'patrol') {
                        ag.state = isExplosion ? 'take_cover' : 'investigate';
                        ag.stateTimer = randRange(1.8, 3.2);
                        ag.tacticalMovePos = null;
                    }
                }
            });
        }

        _buildPatrolWaypoints(spawnPos, index) {
            const baseX = spawnPos.x;
            const baseZ = spawnPos.z;
            const dir = index % 2 === 0 ? 1 : -1;
            const raw = [
                { x: baseX + dir * 4.8, y: spawnPos.y || 0, z: baseZ + 2.4 },
                { x: baseX + dir * 6.5, y: spawnPos.y || 0, z: baseZ - 3.6 },
                { x: baseX - dir * 3.8, y: spawnPos.y || 0, z: baseZ - 2.2 },
                { x: baseX, y: spawnPos.y || 0, z: baseZ + 3.8 }
            ];
            return raw;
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
                role: 'rifleman',
                state: 'patrol',
                stateTimer: randRange(1.4, 2.8),

                // 真人感知與記憶
                awareness: 0,
                hasLineOfSight: false,
                hadLineOfSightLastFrame: false,
                timeSinceLos: 99,
                memoryTimer: 0,
                lastKnownPlayerPos: null,
                lastSeenPlayerVel: { x: 0, z: 0 },

                // 瞄準、反應、彈藥與換彈
                hasAcquiredTarget: false,
                acquireTimer: randRange(TACTICAL_AI_CONFIG.reactionDelayMin, TACTICAL_AI_CONFIG.reactionDelayMax),
                aimWarmup: 0,
                flinchTimer: 0,
                underFireTimer: 0,
                recentHitsCount: 0,
                recentHitResetTimer: 0,
                ammo: TACTICAL_AI_CONFIG.magazineSize,
                maxAmmo: TACTICAL_AI_CONFIG.magazineSize,
                isReloading: false,
                reloadTimer: 0,
                fireTimer: randRange(0.25, 0.55),
                burstRemaining: 0,
                suppressTimer: 0,

                // 姿勢與移動狀態
                isCrouching: false,
                isPeeking: false,
                peekSide: flankDir,
                peekPhase: 'hidden', // 'hidden' | 'peeking'
                peekPhaseTimer: randRange(0.7, 1.3),
                isMoving: false,
                isStrafing: false,
                strafeDir: flankDir,
                strafeTimer: randRange(0.65, 1.45),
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
                isSliding: false,
                isPeeking: ag.isPeeking,
                peekSide: ag.peekSide,
                isReloading: ag.isReloading,
                isMoving: ag.isMoving,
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

        applyDamageToEnemy(soldierId, damage, hitPoint, isHeadshot) {
            const ag = this._agents.get(soldierId);
            if (!ag || ag.hp <= 0) return false;

            const actualDmg = Math.max(0, typeof damage === 'number' ? damage : 0);
            ag.hp = Math.max(0, ag.hp - actualDmg);
            ag.awareness = 1.0;
            ag.flinchTimer = Math.max(ag.flinchTimer, isHeadshot ? 0.55 : 0.32);
            ag.underFireTimer = Math.max(ag.underFireTimer, 2.2);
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

                // 附近隊友目擊隊友陣亡會立即警戒並找掩體
                if (deathPos) {
                    const threatHint = ag.lastKnownPlayerPos || this._squadLastKnownPos || deathPos;
                    this._alertNearbyAgents(threatHint, 28.0, false);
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

            // 推估子彈來源方向並立刻回頭警戒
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

            // 真人受擊本能：血量過低或連續挨槍會優先拉進掩體或立刻橫移換向
            const hpRatio = ag.hp / Math.max(1, ag.maxHp);
            if (!ag.isReloading && (hpRatio <= 0.45 || ag.recentHitsCount >= 2)) {
                ag.recentHitsCount = 0;
                const threat = ag.lastKnownPlayerPos || this._squadLastKnownPos;
                const cover = threat ? this._findBestCoverSpot(ag, threat) : null;
                if (cover) {
                    this._assignCover(ag, cover);
                    ag.state = 'take_cover';
                    ag.stateTimer = randRange(1.8, 3.0);
                    ag.isCrouching = hpRatio <= 0.35;
                } else {
                    // 附近沒掩體就立刻反向橫向拼步閃避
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

        _checkVision(soldier, targetPos, alerted) {
            if (!soldier || !soldier.position || !targetPos) return { inFov: false, centerWeight: 0 };
            const dx = targetPos.x - soldier.position.x;
            const dz = targetPos.z - soldier.position.z;
            const distSq = dx * dx + dz * dz;
            const dist = Math.sqrt(distSq);
            if (dist <= TACTICAL_AI_CONFIG.peripheralRadius) {
                return { inFov: true, centerWeight: 1.0 };
            }

            const yaw = typeof soldier.yaw === 'number' ? soldier.yaw : 0;
            const fwdX = -Math.sin(yaw);
            const fwdZ = -Math.cos(yaw);
            const dot = clamp((dx / dist) * fwdX + (dz / dist) * fwdZ, -1, 1);
            const angle = Math.abs(normalizeAngleRad(Math.acos(dot)));
            const limit = alerted ? TACTICAL_AI_CONFIG.alertedFovHalfAngleRad : TACTICAL_AI_CONFIG.fovHalfAngleRad;
            if (angle > limit) return { inFov: false, centerWeight: 0 };

            const centerWeight = clamp(1.0 - (angle / limit) * 0.65, 0.25, 1.0);
            return { inFov: true, centerWeight: centerWeight };
        }

        _checkLineOfSight(fromPos, toPos) {
            const THREE = global.THREE;
            if (THREE && this.physics && typeof this.physics.raycastCombat === 'function') {
                const dx = toPos.x - fromPos.x;
                const dy = toPos.y - fromPos.y;
                const dz = toPos.z - fromPos.z;
                const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (dist < 0.25) return true;

                const origin = new THREE.Vector3(fromPos.x, fromPos.y, fromPos.z);
                const dir = new THREE.Vector3(dx / dist, dy / dist, dz / dist);

                const hit = this.physics.raycastCombat(origin, dir, {
                    maxDistance: dist,
                    checkEnemies: false,
                    checkExplosives: false,
                    checkWorld: true
                });

                if (!hit || typeof hit.distance !== 'number') return true;
                return hit.distance >= dist - 0.35;
            }
            return !this._isSightBlockedByBoxes(fromPos.x, fromPos.z, toPos.x, toPos.z);
        }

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

        _findBestCoverSpot(ag, threatPos) {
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

                // 計算掩體背對玩家那一側的隱蔽點
                const fromThreatX = box.cx - threatPos.x;
                const fromThreatZ = box.cz - threatPos.z;
                const tDist = Math.hypot(fromThreatX, fromThreatZ) || 1;
                const dirX = fromThreatX / tDist;
                const dirZ = fromThreatZ / tDist;

                // 選擇背離玩家的主軸面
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
                const claimedBy = this._claimedCoverMap.get(key);
                if (claimedBy && claimedBy !== ag.id) continue;

                if (this._isPointBlockedByCover(hideX, hideZ, 0.42)) continue;

                // 確認這個隱蔽點確實能擋住玩家視線
                const blocked = this._isSightBlockedByBoxes(hideX, hideZ, threatPos.x, threatPos.z);
                if (!blocked) continue;

                const travelDist = Math.hypot(hideX - sPos.x, hideZ - sPos.z);
                const distFromThreat = Math.hypot(hideX - threatPos.x, hideZ - threatPos.z);
                if (distFromThreat < 4.0) continue;

                // 建立左右兩個閃身探頭點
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

                const leftValid = !this._isPointBlockedByCover(leftPeek.x, leftPeek.z, 0.4);
                const rightValid = !this._isPointBlockedByCover(rightPeek.x, rightPeek.z, 0.4);
                if (!leftValid && !rightValid) continue;

                let score = 0;
                score -= travelDist * 1.15;
                score -= Math.abs(distFromThreat - idealDist) * 0.65;
                if (box.height >= 1.55) score += 2.5; // 高掩體比矮掩體更安全
                if (ag.activeCover && ag.activeCover.key === key && ag.underFireTimer > 0.8) {
                    score -= 3.5; // 正在挨打時鼓勵換掩體而不是死守同一個角落
                }

                if (score > bestScore) {
                    bestScore = score;
                    best = {
                        key: key,
                        box: box,
                        hidePos: { x: hideX, y: sPos.y || 0, z: hideZ },
                        leftPeekPos: leftValid ? leftPeek : rightPeek,
                        rightPeekPos: rightValid ? rightPeek : leftPeek,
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

        _updateSquadTactics(aliveAgents, dt) {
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

            // 依個性和存活狀態分配動態角色：確保隊伍同時有正面牽制與側翼切入
            let flankerCount = 0;
            let anchorCount = 0;
            for (let i = 0; i < aliveAgents.length; i = i + 1) {
                const ag = aliveAgents[i];
                if (ag.personality === 'flanker' && flankerCount < 2) {
                    ag.role = 'flanker';
                    flankerCount += 1;
                } else if (ag.personality === 'anchor' && anchorCount < 1) {
                    ag.role = 'anchor';
                    anchorCount += 1;
                } else if (ag.personality === 'aggressor') {
                    ag.role = 'point';
                } else {
                    ag.role = 'rifleman';
                }
            }
        }

        _startReload(ag, threatPos) {
            if (ag.isReloading) return;
            ag.isReloading = true;
            ag.reloadTimer = TACTICAL_AI_CONFIG.reloadDuration;
            ag.burstRemaining = 0;
            ag.isPeeking = false;

            if (threatPos) {
                const cover = ag.activeCover || this._findBestCoverSpot(ag, threatPos);
                if (cover) {
                    this._assignCover(ag, cover);
                }
            }
            ag.state = 'reload_cover';
            ag.stateTimer = ag.reloadTimer + 0.25;
        }

        _decideNextState(ag, playerAlive, los, threatPos, distToThreat) {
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
                ag.stateTimer = randRange(2.0, 3.8);
                return;
            }

            // 殘彈不足且剛失去視線：像真人一樣趁機躲起來換彈
            if (!los && ag.ammo <= 7) {
                this._startReload(ag, threatPos);
                return;
            }

            // 沒視線但記得敵人位置：壓制角點、側翼包抄或謹慎推進搜點
            if (!los && hasMemory) {
                ag.isPeeking = false;
                if (ag.timeSinceLos < TACTICAL_AI_CONFIG.suppressDurationMax
                    && (ag.role === 'anchor' || Math.random() < 0.35)
                    && distToThreat <= TACTICAL_AI_CONFIG.firingRange
                    && ag.ammo > 8) {
                    ag.state = 'suppress';
                    ag.suppressTimer = randRange(1.0, 2.0);
                    ag.stateTimer = ag.suppressTimer;
                    ag.isCrouching = Math.random() < 0.5;
                    return;
                }

                if (ag.role === 'flanker' || Math.random() < prof.flankAffinity) {
                    this._assignCover(ag, null);
                    ag.state = 'flank';
                    ag.stateTimer = randRange(2.0, 3.6);
                    ag.isCrouching = false;
                    return;
                }

                ag.state = 'investigate';
                ag.stateTimer = randRange(1.8, 3.0);
                ag.isCrouching = false;
                return;
            }

            // 有視線交戰中
            const roll = Math.random();

            // 1. 低血量或剛承受高壓火力 -> 找掩體閃身打
            if (hpRatio <= 0.42 || (ag.underFireTimer > 1.2 && roll < prof.coverAffinity)) {
                const cover = this._findBestCoverSpot(ag, threatPos);
                if (cover) {
                    this._assignCover(ag, cover);
                    ag.state = 'take_cover';
                    ag.stateTimer = randRange(1.8, 3.0);
                    ag.isCrouching = hpRatio <= 0.35;
                    return;
                }
            }

            // 2. 已經在掩體附近 -> 進入掩體閃身對槍節奏
            if (ag.activeCover) {
                const dHide = Math.hypot(ag.activeCover.hidePos.x - ag.soldier.position.x, ag.activeCover.hidePos.z - ag.soldier.position.z);
                if (dHide < 2.8 && distToThreat > 5.5 && distToThreat < 34.0) {
                    ag.state = 'cover_peek';
                    ag.stateTimer = randRange(2.6, 4.5);
                    return;
                }
            }

            // 3. 嘗試先搶佔好掩體（戰術型與架槍型優先）
            if (distToThreat > 8.5 && roll < prof.coverAffinity * 0.72) {
                const cover = this._findBestCoverSpot(ag, threatPos);
                if (cover) {
                    this._assignCover(ag, cover);
                    ag.state = 'take_cover';
                    ag.stateTimer = randRange(1.8, 3.0);
                    ag.isCrouching = false;
                    return;
                }
            }

            // 4. 遠距或超出舒適射程 -> 側翼切入或向前推進
            if (distToThreat > prof.preferredDistMax + 3.5) {
                ag.state = (Math.random() < prof.flankAffinity) ? 'flank' : 'investigate';
                ag.stateTimer = randRange(1.6, 2.8);
                ag.isCrouching = false;
                ag.isPeeking = false;
                return;
            }

            // 5. 架槍卡點短停（像真人停步穩槍點射）vs 橫向拼步對槍
            if (distToThreat >= 11.0 && Math.random() < prof.holdAffinity * 0.65) {
                ag.state = 'hold_angle';
                ag.stateTimer = randRange(0.85, 1.75);
                ag.isCrouching = Math.random() < prof.crouchPeekChance;
                ag.isPeeking = false;
                return;
            }

            // 6. 近中距離主動對槍：橫向拼步
            ag.state = 'strafe_duel';
            ag.stateTimer = randRange(1.5, 2.8);
            ag.isCrouching = distToThreat > 13.0 && Math.random() < 0.22;
            ag.isPeeking = false;
            ag.strafeTimer = randRange(0.65, 1.35);
            ag.counterStrafePause = 0;
        }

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
                targetPos: targetPos
            });
        }

        _tryEnemyFire(ag, distToTarget, targetEyePos, isSuppressive) {
            if (ag.isReloading) return;
            if (ag.ammo <= 0) {
                this._startReload(ag, targetEyePos);
                return;
            }

            ag.ammo = Math.max(0, ag.ammo - 1);
            this._emitEnemyFireEvent(ag, targetEyePos);

            if (this.upperLowerIK && typeof this.upperLowerIK.triggerEnemyFireKick === 'function') {
                this.upperLowerIK.triggerEnemyFireKick(ag.id);
            }

            // 壓制射擊只是對角點開火施壓，不直接憑空扣玩家血
            if (isSuppressive) {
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

            // 真人穩槍與收斂加成
            chance += clamp(ag.aimWarmup * 0.12, 0, 0.12);
            if (ag.isCrouching) chance += TACTICAL_AI_CONFIG.hitChanceCrouchBonus;
            if (!ag.isMoving || ag.counterStrafePause > 0) chance += TACTICAL_AI_CONFIG.hitChanceStandStillBonus;
            else chance -= TACTICAL_AI_CONFIG.hitChanceMovePenalty;

            if (ag.flinchTimer > 0) chance -= TACTICAL_AI_CONFIG.hitChanceFlinchPenalty;
            if (isPlayerAiming) chance -= TACTICAL_AI_CONFIG.hitChanceAdsPenalty;
            if (isPlayerSliding) chance -= TACTICAL_AI_CONFIG.hitChanceSlidePenalty;
            if (isPlayerMoving) chance -= TACTICAL_AI_CONFIG.hitChancePlayerMovePenalty;

            chance = clamp(chance, 0.05, 0.68);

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

        _applyMovementAndOrientation(ag, threatPos, hasLos, dt) {
            const s = ag.soldier;
            if (!s || !s.position) return;

            const sPos = s.position;
            let moveX = 0;
            let moveZ = 0;
            let desiredSpeed = 0;
            let faceThreat = false;
            let useLateralShuffle = false;

            const curYaw = typeof s.yaw === 'number' ? s.yaw : 0;

            if (ag.state === 'patrol') {
                ag.isPeeking = false;
                ag.isCrouching = false;

                if (ag.patrolPauseTimer > 0) {
                    ag.patrolPauseTimer -= dt;
                    // 停點觀察四周，像真人巡邏警戒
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
                        }
                    }
                }
            } else if (ag.state === 'hold_angle') {
                // 真人架槍短停：站穩或蹲穩瞄準，不無意義亂晃
                faceThreat = Boolean(threatPos);
                desiredSpeed = 0;
                ag.isPeeking = false;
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
                        desiredSpeed = dist > 3.0 ? TACTICAL_AI_CONFIG.retreatSpeed : TACTICAL_AI_CONFIG.crouchShuffleSpeed;
                        faceThreat = dist <= 3.0 && Boolean(threatPos);
                        useLateralShuffle = faceThreat;
                    } else {
                        faceThreat = Boolean(threatPos);
                        desiredSpeed = 0;
                    }
                } else if (threatPos) {
                    // 沒有掩體就邊橫移後撤邊換彈
                    const dx = sPos.x - threatPos.x;
                    const dz = sPos.z - threatPos.z;
                    const dist = Math.hypot(dx, dz) || 1;
                    const rx = -dz / dist;
                    const rz = dx / dist;
                    const mx = (dx / dist) * 0.65 + rx * ag.strafeDir * 0.75;
                    const mz = (dz / dist) * 0.65 + rz * ag.strafeDir * 0.75;
                    const mlen = Math.hypot(mx, mz) || 1;
                    moveX = mx / mlen;
                    moveZ = mz / mlen;
                    desiredSpeed = TACTICAL_AI_CONFIG.crouchShuffleSpeed;
                    faceThreat = true;
                    useLateralShuffle = true;
                }
            } else if (ag.state === 'take_cover') {
                ag.isPeeking = false;
                if (ag.activeCover) {
                    const dx = ag.activeCover.hidePos.x - sPos.x;
                    const dz = ag.activeCover.hidePos.z - sPos.z;
                    const dist = Math.hypot(dx, dz);
                    if (dist <= 0.65) {
                        // 抵達掩體 -> 切入閃身對槍
                        ag.state = 'cover_peek';
                        ag.peekPhase = 'hidden';
                        ag.peekPhaseTimer = randRange(0.45, 0.95);
                        ag.stateTimer = randRange(2.8, 4.8);
                        faceThreat = Boolean(threatPos);
                        desiredSpeed = 0;
                    } else {
                        const steered = this._steerAroundObstacles(sPos, dx / dist, dz / dist);
                        moveX = steered.x;
                        moveZ = steered.z;
                        // 距離遠就正常前跑衝進掩體；近距離則面敵橫移拼步進掩體
                        const nearCover = dist < 3.6 && hasLos;
                        faceThreat = nearCover;
                        useLateralShuffle = nearCover;
                        desiredSpeed = nearCover
                            ? TACTICAL_AI_CONFIG.strafeShuffleSpeed
                            : (ag.isCrouching ? TACTICAL_AI_CONFIG.crouchShuffleSpeed : TACTICAL_AI_CONFIG.retreatSpeed);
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
                            ag.peekPhase = 'peeking';
                            ag.peekPhaseTimer = randRange(0.95, 1.55);
                            if (Math.random() < 0.35) ag.peekSide *= -1;
                        } else {
                            ag.peekPhase = 'hidden';
                            ag.peekPhaseTimer = randRange(0.75, 1.45);
                        }
                    }

                    const targetPt = ag.peekPhase === 'peeking'
                        ? (ag.peekSide >= 0 ? ag.activeCover.rightPeekPos : ag.activeCover.leftPeekPos)
                        : ag.activeCover.hidePos;

                    ag.isPeeking = ag.peekPhase === 'peeking';
                    ag.isCrouching = ag.peekPhase === 'hidden'
                        ? true
                        : (ag.activeCover.isLowCover ? false : (Math.random() < 0.01 ? !ag.isCrouching : ag.isCrouching));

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
                    } else {
                        desiredSpeed = 0;
                    }
                }
            } else if (ag.state === 'strafe_duel') {
                faceThreat = Boolean(threatPos);
                ag.isPeeking = false;

                if (threatPos) {
                    // 真人急停與不規則換向節奏
                    if (ag.counterStrafePause > 0) {
                        ag.counterStrafePause -= dt;
                        desiredSpeed = 0;
                    } else {
                        ag.strafeTimer -= dt;
                        if (ag.strafeTimer <= 0) {
                            ag.strafeDir *= -1;
                            ag.flankDir = ag.strafeDir;
                            ag.strafeTimer = randRange(0.68, 1.48);
                            // 偶爾急停 0.18~0.34 秒穩槍點射（真人對槍習慣）
                            if (Math.random() < 0.45) {
                                ag.counterStrafePause = randRange(0.18, 0.34);
                            }
                        }

                        const toTX = threatPos.x - sPos.x;
                        const toTZ = threatPos.z - sPos.z;
                        const dist = Math.hypot(toTX, toTZ) || 1;
                        const dirX = toTX / dist;
                        const dirZ = toTZ / dist;
                        // 面向威脅時的右側方向
                        const rightX = -dirZ;
                        const rightZ = dirX;

                        let radialBias = 0;
                        if (dist < ag.profile.preferredDistMin) radialBias = -0.28;
                        else if (dist > ag.profile.preferredDistMax) radialBias = 0.28;

                        let rawX = rightX * ag.strafeDir + dirX * radialBias;
                        let rawZ = rightZ * ag.strafeDir + dirZ * radialBias;
                        const rlen = Math.hypot(rawX, rawZ) || 1;
                        rawX /= rlen;
                        rawZ /= rlen;

                        // 若側移方向頂到牆，主動反轉拼步方向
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
                    desiredSpeed = 1.15;
                    useLateralShuffle = true;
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

                    // 繞側翼推進（視線外正常全速前跑；看到玩家時保持半側翼前進）
                    const forwardWeight = dist > 12.0 ? 0.58 : 0.25;
                    const lateralWeight = 0.82;
                    let rawX = dirX * forwardWeight + rightX * ag.flankDir * lateralWeight;
                    let rawZ = dirZ * forwardWeight + rightZ * ag.flankDir * lateralWeight;
                    const rlen = Math.hypot(rawX, rawZ) || 1;
                    const steered = this._steerAroundObstacles(sPos, rawX / rlen, rawZ / rlen);

                    moveX = steered.x;
                    moveZ = steered.z;
                    faceThreat = hasLos && dist < 14.0;
                    useLateralShuffle = faceThreat;
                    desiredSpeed = faceThreat ? TACTICAL_AI_CONFIG.strafeShuffleSpeed : TACTICAL_AI_CONFIG.flankSprintSpeed;
                }
            } else if (ag.state === 'investigate') {
                ag.isPeeking = false;
                if (threatPos) {
                    // 預判玩家剛藏身後的移動偏移
                    const targetX = threatPos.x + this._squadLastKnownVel.x * 0.45;
                    const targetZ = threatPos.z + this._squadLastKnownVel.z * 0.45;
                    const dx = targetX - sPos.x;
                    const dz = targetZ - sPos.z;
                    const dist = Math.hypot(dx, dz);

                    if (dist > 1.8) {
                        const steered = this._steerAroundObstacles(sPos, dx / dist, dz / dist);
                        moveX = steered.x;
                        moveZ = steered.z;
                        // 靠近角點（< 6m）時轉為戒備清角
                        const clearingCorner = dist < 6.0;
                        faceThreat = clearingCorner || hasLos;
                        useLateralShuffle = false;
                        desiredSpeed = clearingCorner ? TACTICAL_AI_CONFIG.investigateSpeed : TACTICAL_AI_CONFIG.advanceSpeed;
                    } else {
                        faceThreat = true;
                        desiredSpeed = 0;
                    }
                }
            }

            // 計算目標朝向（真人平滑轉身速度，近距或受擊轉更快）
            let desiredYaw = curYaw;
            if (faceThreat && threatPos) {
                desiredYaw = Math.atan2(-(threatPos.x - sPos.x), -(threatPos.z - sPos.z));
            } else if (desiredSpeed > 0.1) {
                desiredYaw = Math.atan2(-moveX, -moveZ);
            } else if (ag.state === 'patrol' && ag.patrolPauseTimer > 0) {
                desiredYaw = curYaw + ag.scanYawOffset * dt * 2.5;
            }

            const diffYaw = normalizeAngleRad(desiredYaw - curYaw);
            const turnRate = (faceThreat || ag.flinchTimer > 0) ? 10.5 : 6.2;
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
            const isMoving = actualSpeed > 0.10;
            const isStrafing = isMoving && (
                (useLateralShuffle && Math.abs(rightSpeed) >= 0.18) ||
                (Math.abs(rightSpeed) >= 0.22 && Math.abs(rightSpeed) >= Math.abs(forwardSpeed) * 0.65)
            );

            ag.speed = actualSpeed;
            ag.forwardSpeed = forwardSpeed;
            ag.rightSpeed = rightSpeed;
            ag.isMoving = isMoving;
            ag.isStrafing = isStrafing;
            ag.velocity = { x: vx, y: 0, z: vz };

            // 同步寫回 soldier 物件供 27 與 37 讀取
            s.velocity = ag.velocity;
            s.moveSpeed = actualSpeed;
            s.forwardSpeed = forwardSpeed;
            s.rightSpeed = rightSpeed;
            s.isMoving = isMoving;
            s.isStrafing = isStrafing;
            s.isCrouching = ag.isCrouching;
            s.isPeeking = ag.isPeeking;
            s.peekSide = ag.peekSide;
            s.isReloading = ag.isReloading;
        }

        update(deltaTime, playerCtx) {
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') {
                return;
            }

            this._coverRefreshTimer -= dt;
            if (this._coverRefreshTimer <= 0 || this._coverBoxes.length === 0) {
                this._refreshCoverCache();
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

            this._updateSquadTactics(activeAgents, dt);

            for (let i = 0; i < activeAgents.length; i = i + 1) {
                const ag = activeAgents[i];
                const s = ag.soldier;

                // 計時器遞減
                if (ag.flinchTimer > 0) ag.flinchTimer = Math.max(0, ag.flinchTimer - dt);
                if (ag.underFireTimer > 0) ag.underFireTimer = Math.max(0, ag.underFireTimer - dt);
                if (ag.recentHitResetTimer > 0) {
                    ag.recentHitResetTimer -= dt;
                    if (ag.recentHitResetTimer <= 0) ag.recentHitsCount = 0;
                }

                // 處理換彈計時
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

                const alerted = ag.awareness > 0.25 || Boolean(ag.lastKnownPlayerPos) || Boolean(this._squadLastKnownPos);
                const inRange = playerAlive && distToPlayer <= TACTICAL_AI_CONFIG.detectionRange;
                const vis = inRange ? this._checkVision(s, pEye, alerted) : { inFov: false, centerWeight: 0 };
                const los = vis.inFov ? this._checkLineOfSight(eyeFrom, pEye) : false;

                ag.hadLineOfSightLastFrame = ag.hasLineOfSight;
                ag.hasLineOfSight = los;

                if (los) {
                    const distFactor = clamp(1.35 - distToPlayer / TACTICAL_AI_CONFIG.detectionRange, 0.45, 1.35);
                    ag.awareness = clamp(ag.awareness + dt * 3.2 * vis.centerWeight * distFactor, 0, 1);
                    ag.timeSinceLos = 0;
                    ag.lastKnownPlayerPos = { x: pPos.x, y: pPos.y || 0, z: pPos.z };
                    ag.lastSeenPlayerVel = { x: this._playerEstVel.x, z: this._playerEstVel.z };
                    ag.memoryTimer = TACTICAL_AI_CONFIG.memoryDuration;
                    ag.aimTarget = { x: pEye.x, y: pEye.y, z: pEye.z };

                    // 排隊小隊報點（模擬真實語音回報延遲）
                    if (!this._squadCalloutPending) {
                        this._squadCalloutPending = {
                            pos: { x: pPos.x, y: pPos.y || 0, z: pPos.z },
                            vel: { x: this._playerEstVel.x, z: this._playerEstVel.z },
                            timer: randRange(TACTICAL_AI_CONFIG.squadCalloutDelayMin, TACTICAL_AI_CONFIG.squadCalloutDelayMax)
                        };
                    }

                    if (!ag.hasAcquiredTarget) {
                        ag.acquireTimer -= dt * (0.75 + 0.5 * vis.centerWeight);
                        if (ag.acquireTimer <= 0) {
                            ag.hasAcquiredTarget = true;
                            ag.aimWarmup = 0;
                        }
                    } else {
                        ag.aimWarmup = clamp(ag.aimWarmup + dt * 0.85, 0, 1);
                    }

                    // 剛從巡邏／搜點突然看到人：立刻反應切入戰鬥決策
                    if (!ag.hadLineOfSightLastFrame && (ag.state === 'patrol' || ag.state === 'investigate')) {
                        ag.stateTimer = Math.min(ag.stateTimer, 0.12);
                    }
                } else {
                    ag.timeSinceLos += dt;
                    ag.hasAcquiredTarget = false;
                    ag.aimWarmup = Math.max(0, ag.aimWarmup - dt * 1.4);

                    // 掩體閃身重探時反應更快，初次發現較慢
                    const isQuickRepeek = ag.state === 'cover_peek' || ag.timeSinceLos < 2.2;
                    ag.acquireTimer = isQuickRepeek
                        ? randRange(TACTICAL_AI_CONFIG.repeekReactionMin, TACTICAL_AI_CONFIG.repeekReactionMax)
                        : randRange(TACTICAL_AI_CONFIG.reactionDelayMin, TACTICAL_AI_CONFIG.reactionDelayMax);

                    if (ag.memoryTimer > 0) {
                        ag.memoryTimer = Math.max(0, ag.memoryTimer - dt);
                        if (ag.memoryTimer <= 0) {
                            ag.lastKnownPlayerPos = null;
                        }
                    }

                    if (!ag.lastKnownPlayerPos && this._squadLastKnownPos && this._squadMemoryTimer > 0) {
                        ag.lastKnownPlayerPos = {
                            x: this._squadLastKnownPos.x,
                            y: this._squadLastKnownPos.y,
                            z: this._squadLastKnownPos.z
                        };
                        ag.memoryTimer = this._squadMemoryTimer;
                        ag.awareness = Math.max(ag.awareness, 0.65);
                    }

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

                // 開火邏輯（含點射節奏與壓制射擊）
                const canDirectFire = playerAlive && los && ag.hasAcquiredTarget && !ag.isReloading
                    && distToPlayer <= TACTICAL_AI_CONFIG.firingRange
                    && !(ag.state === 'cover_peek' && ag.peekPhase === 'hidden');

                const canSuppressFire = playerAlive && !los && ag.state === 'suppress' && !ag.isReloading
                    && activeThreatPos && distToThreat <= TACTICAL_AI_CONFIG.firingRange;

                if (canDirectFire || canSuppressFire) {
                    ag.fireTimer -= dt;
                    if (ag.fireTimer <= 0) {
                        const aimPt = canDirectFire ? pEye : ag.aimTarget;
                        this._tryEnemyFire(ag, canDirectFire ? distToPlayer : distToThreat, aimPt, !canDirectFire);

                        if (ag.burstRemaining > 1) {
                            ag.burstRemaining -= 1;
                            ag.fireTimer = TACTICAL_AI_CONFIG.shotIntervalBase
                                + Math.random() * TACTICAL_AI_CONFIG.shotIntervalJitter;
                        } else {
                            // 依距離調整真人點射發數與間隔
                            const d = canDirectFire ? distToPlayer : distToThreat;
                            if (d <= TACTICAL_AI_CONFIG.closeCombatDist) {
                                ag.burstRemaining = 3 + Math.floor(Math.random() * 3); // 3~5發
                                ag.fireTimer = TACTICAL_AI_CONFIG.burstCooldownClose + Math.random() * 0.30;
                            } else if (d <= TACTICAL_AI_CONFIG.mediumCombatDist) {
                                ag.burstRemaining = 2 + Math.floor(Math.random() * 3); // 2~4發
                                ag.fireTimer = TACTICAL_AI_CONFIG.burstCooldownMid + Math.random() * 0.40;
                            } else {
                                ag.burstRemaining = 1 + Math.floor(Math.random() * 2); // 1~2發精準點射
                                ag.fireTimer = TACTICAL_AI_CONFIG.burstCooldownFar + Math.random() * 0.45;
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
        TACTICAL_AI_CONFIG: TACTICAL_AI_CONFIG
    };

    TacticalWarfare.EnemyTacticalAI = enemyTacticalAIInstance;
    TacticalWarfare.registerModule('30_enemy_tactical_ai', moduleExport);
})(window);
