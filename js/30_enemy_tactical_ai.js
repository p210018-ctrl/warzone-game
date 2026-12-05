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
        detectionRange: 48.0,
        firingRange: 36.0,
        closeCombatDist: 10.5,
        mediumCombatDist: 23.0,
        fovHalfAngleRad: (75 * Math.PI) / 180,
        alertedFovHalfAngleRad: (135 * Math.PI) / 180,
        memoryDuration: 8.5,
        acquisitionDelayMin: 0.22,
        acquisitionDelayMax: 0.48,
        burstShotsMin: 3,
        burstShotsMax: 5,
        shotIntervalBase: 0.14,
        shotIntervalJitter: 0.06,
        burstCooldownBase: 0.85,
        burstCooldownJitter: 0.40,
        baseDamageClose: 14,
        baseDamageMid: 10,
        baseDamageFar: 6,
        hitChanceBase: 0.44,
        hitChanceCloseBonus: 0.15,
        hitChanceFarPenalty: 0.20,
        hitChanceAdsPenalty: 0.14,
        hitChanceSlidePenalty: 0.22,
        hitChanceMovePenalty: 0.08,
        hitChanceCoverPenalty: 0.12,
        crabStrafeSpeed: 2.75,
        crabCrouchStrafeSpeed: 1.85,
        advanceSpeed: 3.85,
        patrolSpeed: 2.25,
        separationRadius: 2.3,
        obstacleProbeDist: 1.15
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

    class EnemyTacticalAI {
        constructor() {
            this.initialized = false;
            this.soldierManager = null;
            this.locomotion = null;
            this.upperLowerIK = null;
            this.physics = null;

            this._agents = new Map();
            this._unsubscribers = [];
            this._squadLastKnownPos = null;
            this._squadMemoryTimer = 0;
        }

        init(options) {
            const opts = options || {};
            this.soldierManager = opts.soldierManager || TacticalWarfare.EnemySoldierMesh || null;
            this.locomotion = opts.locomotion || TacticalWarfare.EnemyWarzoneLocomotion || null;
            this.upperLowerIK = opts.upperLowerIK || TacticalWarfare.EnemyUpperLowerIK || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;

            this.clearAgents();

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
                            this._alertNearbyAgents(origin, 46.0);
                        }
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this.clearAgents();
                    })
                );
            }
        }

        _alertNearbyAgents(soundPos, radius) {
            const rSq = radius * radius;
            let heardAny = false;
            this._agents.forEach((ag) => {
                if (!ag || ag.hp <= 0 || !ag.soldier || !ag.soldier.alive || !ag.soldier.position) return;
                if (horizontalDistSq(ag.soldier.position, soundPos) <= rSq) {
                    heardAny = true;
                    ag.alertLevel = clamp(ag.alertLevel + 0.55, 0, 1);
                    if (!ag.hasLineOfSight) {
                        ag.lastKnownPlayerPos = { x: soundPos.x, y: soundPos.y || 0, z: soundPos.z };
                        ag.memoryTimer = Math.max(ag.memoryTimer, TACTICAL_AI_CONFIG.memoryDuration * 0.8);
                        ag.tacticalMovePos = null;
                        if (ag.state === 'patrol') {
                            ag.state = 'investigate';
                            ag.stateTimer = 3.0;
                        }
                    }
                }
            });
            if (heardAny) {
                this._squadLastKnownPos = { x: soundPos.x, y: soundPos.y || 0, z: soundPos.z };
                this._squadMemoryTimer = Math.max(this._squadMemoryTimer, TACTICAL_AI_CONFIG.memoryDuration * 0.8);
            }
        }

        _buildPatrolWaypoints(spawnPos, index) {
            const baseX = spawnPos.x;
            const baseZ = spawnPos.z;
            const dir = index % 2 === 0 ? 1 : -1;
            return [
                { x: baseX + dir * 5.0, y: spawnPos.y || 0, z: baseZ + 3.0 },
                { x: baseX + dir * 7.5, y: spawnPos.y || 0, z: baseZ - 3.5 },
                { x: baseX - dir * 4.0, y: spawnPos.y || 0, z: baseZ - 2.5 },
                { x: baseX, y: spawnPos.y || 0, z: baseZ + 4.5 }
            ];
        }

        registerAgent(soldier, customHp) {
            if (!soldier || !soldier.id) return null;
            const hp = typeof customHp === 'number' && customHp > 0 ? customHp : TACTICAL_AI_CONFIG.defaultHp;
            const spawnPos = soldier.position
                ? { x: soldier.position.x, y: soldier.position.y || 0, z: soldier.position.z }
                : { x: 0, y: 0, z: -18 };

            const index = this._agents.size;
            const flankDir = index % 2 === 0 ? 1 : -1;
            const waypoints = this._buildPatrolWaypoints(spawnPos, index);

            const agent = {
                id: soldier.id,
                soldier: soldier,
                hp: hp,
                maxHp: hp,
                role: 'point',
                state: 'patrol',
                stateTimer: 1.8 + Math.random() * 1.5,
                duelPhaseTimer: 1.4 + Math.random() * 1.0,
                isHoldingFireStance: false,
                fireTimer: 0.4 + Math.random() * 0.6,
                burstRemaining: 0,
                acquireTimer: 0,
                hasAcquiredTarget: false,
                alertLevel: 0,
                memoryTimer: 0,
                isCrouching: false,
                isMoving: false,
                isStrafing: false,
                strafeDir: flankDir,
                rightSpeed: 0,
                speed: 0,
                velocity: { x: 0, y: 0, z: 0 },
                hasLineOfSight: false,
                flankDir: flankDir,
                waypoints: waypoints,
                waypointIdx: 0,
                anchorPos: spawnPos,
                lastKnownPlayerPos: null,
                tacticalMovePos: null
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
                state: ag.state,
                isCrouching: ag.isCrouching,
                isMoving: ag.isMoving,
                isStrafing: ag.isStrafing,
                strafeDir: ag.strafeDir,
                rightSpeed: ag.rightSpeed,
                speed: ag.speed,
                velocity: ag.velocity,
                hasLineOfSight: ag.hasLineOfSight,
                alerted: ag.alertLevel > 0.25 || ag.hasLineOfSight || Boolean(ag.lastKnownPlayerPos),
                hasTarget: ag.hasLineOfSight || Boolean(ag.lastKnownPlayerPos),
                position: ag.soldier && ag.soldier.position ? ag.soldier.position : null,
                yaw: ag.soldier && typeof ag.soldier.yaw === 'number' ? ag.soldier.yaw : 0
            };
        }

        getAliveCount() {
            let count = 0;
            this._agents.forEach((ag) => {
                if (ag && ag.hp > 0 && ag.soldier && ag.soldier.alive) {
                    count += 1;
                }
            });
            return count;
        }

        applyDamageToEnemy(soldierId, damage, hitPoint, isHeadshot) {
            const ag = this._agents.get(soldierId);
            if (!ag || ag.hp <= 0) return false;

            const actualDmg = Math.max(0, typeof damage === 'number' ? damage : 0);
            ag.hp = Math.max(0, ag.hp - actualDmg);
            ag.alertLevel = 1.0;

            if (this.upperLowerIK && typeof this.upperLowerIK.triggerEnemyHitFlinch === 'function') {
                this.upperLowerIK.triggerEnemyHitFlinch(soldierId, Math.random() < 0.5 ? -1 : 1);
            }

            if (ag.hp <= 0) {
                if (ag.soldier && typeof ag.soldier.markDead === 'function') {
                    ag.soldier.markDead();
                }
                this._agents.delete(soldierId);

                if (EventBus && Events.ENEMY_KILL) {
                    EventBus.emit(Events.ENEMY_KILL, {
                        enemyId: soldierId,
                        enemy: ag.soldier,
                        point: hitPoint || (ag.soldier && ag.soldier.position),
                        isHeadshot: Boolean(isHeadshot)
                    });
                }
                return true;
            }

            if (ag.soldier && ag.soldier.position) {
                const sPos = ag.soldier.position;
                const yaw = typeof ag.soldier.yaw === 'number' ? ag.soldier.yaw : 0;
                const approxThreatPos = (hitPoint && typeof hitPoint.x === 'number' && typeof hitPoint.z === 'number')
                    ? {
                        x: sPos.x + (hitPoint.x - sPos.x) * 1.6,
                        y: typeof hitPoint.y === 'number' ? hitPoint.y : (sPos.y || 0),
                        z: sPos.z + (hitPoint.z - sPos.z) * 1.6
                    }
                    : { x: sPos.x + Math.sin(yaw) * 8.0, y: sPos.y || 0, z: sPos.z + Math.cos(yaw) * 8.0 };

                ag.lastKnownPlayerPos = approxThreatPos;
                ag.memoryTimer = TACTICAL_AI_CONFIG.memoryDuration;
                this._squadLastKnownPos = { x: approxThreatPos.x, y: approxThreatPos.y, z: approxThreatPos.z };
                this._squadMemoryTimer = Math.max(this._squadMemoryTimer, TACTICAL_AI_CONFIG.memoryDuration);
            }

            // 受擊反應：低血量立刻蹲下掩護，否則切入戰術橫移反擊
            const lowHp = ag.hp <= ag.maxHp * 0.42;
            ag.state = lowHp ? 'cover_hold' : 'duel_strafe';
            ag.stateTimer = lowHp ? 2.6 : 2.0;
            ag.isCrouching = lowHp;
            ag.isHoldingFireStance = false;
            ag.tacticalMovePos = null;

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

        _isWithinFov(soldier, targetPos, alerted) {
            if (!soldier || !soldier.position || !targetPos) return false;
            const dx = targetPos.x - soldier.position.x;
            const dz = targetPos.z - soldier.position.z;
            const distSq = dx * dx + dz * dz;
            if (distSq < 2.2) return true;

            const yaw = typeof soldier.yaw === 'number' ? soldier.yaw : 0;
            const fwdX = -Math.sin(yaw);
            const fwdZ = -Math.cos(yaw);
            const len = Math.sqrt(distSq) || 1;
            const dot = clamp((dx / len) * fwdX + (dz / len) * fwdZ, -1, 1);
            const angle = Math.acos(dot);
            const limit = alerted ? TACTICAL_AI_CONFIG.alertedFovHalfAngleRad : TACTICAL_AI_CONFIG.fovHalfAngleRad;
            return Math.abs(normalizeAngleRad(angle)) <= limit;
        }

        _checkLineOfSight(fromPos, toPos) {
            const THREE = global.THREE;
            if (!THREE || !this.physics || typeof this.physics.raycastCombat !== 'function') {
                return true;
            }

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

        _isMoveBlocked(pos, dirX, dirZ, probeDist) {
            const THREE = global.THREE;
            if (!THREE || !this.physics || typeof this.physics.raycastCombat !== 'function') {
                return false;
            }
            const origin = new THREE.Vector3(pos.x, (pos.y || 0) + 0.9, pos.z);
            const dir = new THREE.Vector3(dirX, 0, dirZ).normalize();
            const hit = this.physics.raycastCombat(origin, dir, {
                maxDistance: probeDist,
                checkEnemies: false,
                checkExplosives: false,
                checkWorld: true
            });
            return Boolean(hit && typeof hit.distance === 'number' && hit.distance < probeDist);
        }

        _computeSeparation(ag, activeAgents) {
            let sepX = 0;
            let sepZ = 0;
            const pos = ag.soldier.position;
            const minR = TACTICAL_AI_CONFIG.separationRadius;

            for (let i = 0; i < activeAgents.length; i = i + 1) {
                const other = activeAgents[i];
                if (!other || other.id === ag.id || !other.soldier || !other.soldier.position) continue;
                const dx = pos.x - other.soldier.position.x;
                const dz = pos.z - other.soldier.position.z;
                const d = Math.hypot(dx, dz);
                if (d > 0.001 && d < minR) {
                    const push = (minR - d) / minR;
                    sepX += (dx / d) * push;
                    sepZ += (dz / d) * push;
                }
            }
            return { x: sepX, z: sepZ };
        }

        _assignSquadRoles(aliveAgents) {
            if (!Array.isArray(aliveAgents) || aliveAgents.length === 0) return;
            const roles = ['point', 'flank_left', 'flank_right', 'suppress'];
            for (let i = 0; i < aliveAgents.length; i = i + 1) {
                const ag = aliveAgents[i];
                ag.role = roles[i % roles.length];
                if (ag.role === 'flank_left') ag.flankDir = -1;
                else if (ag.role === 'flank_right') ag.flankDir = 1;
            }
        }

        _computeTacticalMoveTarget(ag, threatPos) {
            const sPos = ag.soldier.position;

            if (!threatPos) {
                const pts = ag.waypoints || [];
                if (pts.length === 0) {
                    return { x: ag.anchorPos.x, y: sPos.y || 0, z: ag.anchorPos.z };
                }
                let wp = pts[ag.waypointIdx % pts.length];
                if (Math.hypot(wp.x - sPos.x, wp.z - sPos.z) < 1.2) {
                    ag.waypointIdx = (ag.waypointIdx + 1) % pts.length;
                    wp = pts[ag.waypointIdx];
                }
                return { x: wp.x, y: sPos.y || 0, z: wp.z };
            }

            const toThreatX = threatPos.x - sPos.x;
            const toThreatZ = threatPos.z - sPos.z;
            const dist = Math.hypot(toThreatX, toThreatZ) || 1;
            const dirX = toThreatX / dist;
            const dirZ = toThreatZ / dist;
            const rightX = -dirZ;
            const rightZ = dirX;
            const sideSign = ag.flankDir >= 0 ? 1 : -1;

            if (ag.state === 'investigate') {
                return {
                    x: threatPos.x + rightX * sideSign * 2.2,
                    y: sPos.y || 0,
                    z: threatPos.z + rightZ * sideSign * 2.2
                };
            }

            if (ag.state === 'flank') {
                const lateralStep = dist < TACTICAL_AI_CONFIG.closeCombatDist ? 6.0 : 8.5;
                const forwardStep = dist > 12.0 ? 4.5 : 0.5;
                return {
                    x: sPos.x + rightX * sideSign * lateralStep + dirX * forwardStep,
                    y: sPos.y || 0,
                    z: sPos.z + rightZ * sideSign * lateralStep + dirZ * forwardStep
                };
            }

            if (ag.state === 'advance') {
                const stopDist = ag.role === 'suppress' ? 17.0 : 11.0;
                const advanceDist = Math.max(0, Math.min(dist - stopDist, 6.5));
                return {
                    x: sPos.x + dirX * advanceDist + rightX * sideSign * 2.8,
                    y: sPos.y || 0,
                    z: sPos.z + dirZ * advanceDist + rightZ * sideSign * 2.8
                };
            }

            return {
                x: sPos.x + rightX * sideSign * 4.0,
                y: sPos.y || 0,
                z: sPos.z + rightZ * sideSign * 4.0
            };
        }

        _decideNextState(ag, playerAlive, los, distToThreat) {
            const hasThreatMemory = Boolean(ag.lastKnownPlayerPos && ag.memoryTimer > 0);

            if (!playerAlive || (!los && !hasThreatMemory)) {
                ag.state = ag.alertLevel > 0.35 ? 'investigate' : 'patrol';
                ag.isCrouching = false;
                ag.isHoldingFireStance = false;
                return;
            }

            if (!los && hasThreatMemory) {
                ag.state = (ag.role === 'flank_left' || ag.role === 'flank_right') ? 'flank' : 'investigate';
                ag.isCrouching = false;
                ag.isHoldingFireStance = false;
                return;
            }

            const hpRatio = ag.hp / Math.max(1, ag.maxHp);
            const roll = Math.random();

            if (hpRatio <= 0.38) {
                ag.state = 'cover_hold';
                ag.isCrouching = true;
                ag.isHoldingFireStance = roll < 0.55;
                return;
            }

            // 遠距離優先推進或包抄，不要在 30 公尺外原地螃蟹步
            if (distToThreat > TACTICAL_AI_CONFIG.mediumCombatDist) {
                ag.state = (ag.role === 'flank_left' || ag.role === 'flank_right') ? 'flank' : 'advance';
                ag.isCrouching = false;
                ag.isHoldingFireStance = false;
                return;
            }

            if (ag.role === 'suppress') {
                ag.state = roll < 0.55 ? 'cover_hold' : 'duel_strafe';
                ag.isCrouching = ag.state === 'cover_hold';
                ag.isHoldingFireStance = ag.state === 'cover_hold';
                return;
            }

            if (ag.role === 'flank_left' || ag.role === 'flank_right') {
                ag.state = roll < 0.55 ? 'flank' : 'duel_strafe';
                ag.isCrouching = false;
                ag.isHoldingFireStance = false;
                return;
            }

            // 中近距離交火：交錯使用「螃蟹橫移拉槍」與「推進」
            ag.state = roll < 0.72 ? 'duel_strafe' : 'advance';
            ag.isCrouching = false;
        }

        _emitEnemyFireEvent(ag, targetPos) {
            if (!EventBus) return;
            const sPos = ag.soldier && ag.soldier.position ? ag.soldier.position : null;
            const muzzlePos = sPos
                ? {
                    x: sPos.x - Math.sin(ag.soldier.yaw || 0) * 0.55,
                    y: (sPos.y || 0) + (ag.isCrouching ? 1.05 : 1.38),
                    z: sPos.z - Math.cos(ag.soldier.yaw || 0) * 0.55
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

        _tryEnemyFirePlayer(ag, distToPlayer, playerEyePos) {
            if (!ag.hasAcquiredTarget) return;

            this._emitEnemyFireEvent(ag, playerEyePos);

            if (this.upperLowerIK && typeof this.upperLowerIK.triggerEnemyFireKick === 'function') {
                this.upperLowerIK.triggerEnemyFireKick(ag.id);
            }

            const isPlayerAiming = Boolean(GameState && typeof GameState.get === 'function' && GameState.get('weapons.isAiming', false));
            const isPlayerSliding = Boolean(GameState && typeof GameState.get === 'function' && GameState.get('player.isSliding', false));
            const isPlayerMoving = Boolean(GameState && typeof GameState.get === 'function' && GameState.get('player.isMoving', false));

            let chance = TACTICAL_AI_CONFIG.hitChanceBase;
            if (distToPlayer <= TACTICAL_AI_CONFIG.closeCombatDist) {
                chance += TACTICAL_AI_CONFIG.hitChanceCloseBonus;
            } else if (distToPlayer > TACTICAL_AI_CONFIG.mediumCombatDist) {
                chance -= TACTICAL_AI_CONFIG.hitChanceFarPenalty;
            }

            if (ag.isHoldingFireStance) chance += 0.08; // 定點架槍命中率較高
            if (ag.isMoving) chance -= TACTICAL_AI_CONFIG.hitChanceMovePenalty;
            if (isPlayerAiming) chance -= TACTICAL_AI_CONFIG.hitChanceAdsPenalty;
            if (isPlayerSliding) chance -= TACTICAL_AI_CONFIG.hitChanceSlidePenalty;
            if (isPlayerMoving) chance -= 0.05;

            chance = clamp(chance, 0.06, 0.72);

            if (Math.random() <= chance) {
                const tClose = clamp(distToPlayer / TACTICAL_AI_CONFIG.closeCombatDist, 0, 1);
                const tFar = clamp((distToPlayer - TACTICAL_AI_CONFIG.closeCombatDist) / Math.max(1, TACTICAL_AI_CONFIG.firingRange - TACTICAL_AI_CONFIG.closeCombatDist), 0, 1);
                const rawDmg = distToPlayer <= TACTICAL_AI_CONFIG.closeCombatDist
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
                        targetPos: playerEyePos
                    });
                }
            }
        }

        _moveAndOrientSoldier(ag, navTarget, threatLookPos, hasLos, sepVec, dt) {
            const soldier = ag.soldier;
            if (!soldier || !soldier.position) {
                return { speed: 0, velocity: { x: 0, y: 0, z: 0 }, rightSpeed: 0, isStrafing: false };
            }

            const faceThreat = Boolean(
                threatLookPos &&
                (hasLos || ag.state === 'duel_strafe' || ag.state === 'cover_hold')
            );

            let desiredYaw = typeof soldier.yaw === 'number' ? soldier.yaw : 0;
            if (faceThreat && threatLookPos) {
                desiredYaw = Math.atan2(-(threatLookPos.x - soldier.position.x), -(threatLookPos.z - soldier.position.z));
            } else if (navTarget) {
                const ndx = navTarget.x - soldier.position.x;
                const ndz = navTarget.z - soldier.position.z;
                if (Math.hypot(ndx, ndz) > 0.25) {
                    desiredYaw = Math.atan2(-ndx, -ndz);
                }
            }

            const curYaw = typeof soldier.yaw === 'number' ? soldier.yaw : 0;
            const diffYaw = normalizeAngleRad(desiredYaw - curYaw);
            const turnRate = faceThreat ? 11.5 : 7.5;
            soldier.yaw = curYaw + clamp(diffYaw, -turnRate * dt, turnRate * dt);

            const activeYaw = soldier.yaw;
            const rightX = Math.cos(activeYaw);
            const rightZ = -Math.sin(activeYaw);

            // 定點架槍 / 蹲姿掩護停步射擊
            if (ag.isHoldingFireStance && hasLos) {
                soldier.velocity = { x: 0, y: 0, z: 0 };
                soldier.moveSpeed = 0;
                soldier.rightSpeed = 0;
                soldier.isStrafing = false;
                return { speed: 0, velocity: soldier.velocity, rightSpeed: 0, isStrafing: false };
            }

            let moveX = 0;
            let moveZ = 0;
            let desiredSpeed = 0;
            let forceCrab = false;

            if (ag.state === 'duel_strafe' && threatLookPos) {
                // 戰術橫移對槍：觸發螃蟹拼步
                const toThreatX = threatLookPos.x - soldier.position.x;
                const toThreatZ = threatLookPos.z - soldier.position.z;
                const distThreat = Math.hypot(toThreatX, toThreatZ) || 1;
                const dirToThreatX = toThreatX / distThreat;
                const dirToThreatZ = toThreatZ / distThreat;

                let radialBias = 0;
                if (distThreat < 7.0) radialBias = -0.35;
                else if (distThreat > 20.0) radialBias = 0.30;

                const strafeSign = ag.strafeDir >= 0 ? 1 : -1;
                moveX = rightX * strafeSign + dirToThreatX * radialBias + sepVec.x * 0.5;
                moveZ = rightZ * strafeSign + dirToThreatZ * radialBias + sepVec.z * 0.5;
                desiredSpeed = ag.isCrouching
                    ? TACTICAL_AI_CONFIG.crabCrouchStrafeSpeed
                    : TACTICAL_AI_CONFIG.crabStrafeSpeed;
                forceCrab = true;
            } else if (navTarget) {
                const dx = navTarget.x - soldier.position.x;
                const dz = navTarget.z - soldier.position.z;
                const dist = Math.hypot(dx, dz);
                if (dist >= 0.85) {
                    moveX = (dx / dist) + sepVec.x * 0.55;
                    moveZ = (dz / dist) + sepVec.z * 0.55;
                    if (ag.state === 'patrol') desiredSpeed = TACTICAL_AI_CONFIG.patrolSpeed;
                    else if (ag.state === 'advance' || ag.state === 'flank') desiredSpeed = TACTICAL_AI_CONFIG.advanceSpeed;
                    else desiredSpeed = ag.isCrouching ? 1.85 : 3.1;
                }
            }

            const moveLen = Math.hypot(moveX, moveZ);
            if (moveLen < 1e-4 || desiredSpeed <= 0.05) {
                soldier.velocity = { x: 0, y: 0, z: 0 };
                soldier.moveSpeed = 0;
                soldier.rightSpeed = 0;
                soldier.isStrafing = false;
                return { speed: 0, velocity: soldier.velocity, rightSpeed: 0, isStrafing: false };
            }

            moveX /= moveLen;
            moveZ /= moveLen;

            // 障礙物碰撞檢測：若前方有牆，嘗試反向橫移或停止
            if (this._isMoveBlocked(soldier.position, moveX, moveZ, TACTICAL_AI_CONFIG.obstacleProbeDist)) {
                if (forceCrab) {
                    ag.strafeDir *= -1;
                    moveX = -moveX;
                    moveZ = -moveZ;
                    if (this._isMoveBlocked(soldier.position, moveX, moveZ, TACTICAL_AI_CONFIG.obstacleProbeDist)) {
                        desiredSpeed = 0;
                    }
                } else {
                    // 嘗試沿右側切線繞過
                    const altX = -moveZ;
                    const altZ = moveX;
                    if (!this._isMoveBlocked(soldier.position, altX, altZ, TACTICAL_AI_CONFIG.obstacleProbeDist)) {
                        moveX = altX;
                        moveZ = altZ;
                    } else {
                        desiredSpeed = 0;
                        ag.tacticalMovePos = null;
                    }
                }
            }

            if (desiredSpeed <= 0.05) {
                soldier.velocity = { x: 0, y: 0, z: 0 };
                soldier.moveSpeed = 0;
                soldier.rightSpeed = 0;
                soldier.isStrafing = false;
                return { speed: 0, velocity: soldier.velocity, rightSpeed: 0, isStrafing: false };
            }

            const vx = moveX * desiredSpeed;
            const vz = moveZ * desiredSpeed;
            const rightSpeed = vx * rightX + vz * rightZ;

            soldier.position.x += vx * dt;
            soldier.position.z += vz * dt;
            soldier.velocity = { x: vx, y: 0, z: vz };
            soldier.moveSpeed = desiredSpeed;
            soldier.rightSpeed = rightSpeed;
            soldier.isStrafing = forceCrab || Math.abs(rightSpeed) > 0.35;

            return {
                speed: desiredSpeed,
                velocity: soldier.velocity,
                rightSpeed: rightSpeed,
                isStrafing: soldier.isStrafing
            };
        }

        update(deltaTime, playerCtx) {
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') {
                return;
            }

            if (this._squadMemoryTimer > 0) {
                this._squadMemoryTimer = Math.max(0, this._squadMemoryTimer - dt);
                if (this._squadMemoryTimer <= 0) {
                    this._squadLastKnownPos = null;
                }
            }

            const pPos = playerCtx && playerCtx.position ? playerCtx.position : { x: 0, y: 0, z: 24 };
            const pEye = playerCtx && playerCtx.eyePosition
                ? playerCtx.eyePosition
                : { x: pPos.x, y: (pPos.y || 0) + 1.6, z: pPos.z };
            const playerAlive = playerCtx && typeof playerCtx.alive === 'boolean' ? playerCtx.alive : true;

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

            this._assignSquadRoles(activeAgents);

            for (let i = 0; i < activeAgents.length; i = i + 1) {
                const ag = activeAgents[i];
                const s = ag.soldier;

                const dx = pPos.x - s.position.x;
                const dz = pPos.z - s.position.z;
                const distToPlayer = Math.hypot(dx, dz);

                const eyeFrom = {
                    x: s.position.x,
                    y: (s.position.y || 0) + (ag.isCrouching ? 1.15 : 1.52),
                    z: s.position.z
                };

                const alerted = ag.alertLevel > 0.2 || Boolean(ag.lastKnownPlayerPos) || Boolean(this._squadLastKnownPos);
                const inRange = playerAlive && distToPlayer <= TACTICAL_AI_CONFIG.detectionRange;
                const inFov = inRange && (distToPlayer <= 5.5 || this._isWithinFov(s, pEye, alerted));
                const los = inFov ? this._checkLineOfSight(eyeFrom, pEye) : false;

                ag.hasLineOfSight = los;

                if (los) {
                    ag.alertLevel = clamp(ag.alertLevel + dt * 2.8, 0, 1);
                    ag.lastKnownPlayerPos = { x: pPos.x, y: pPos.y || 0, z: pPos.z };
                    ag.memoryTimer = TACTICAL_AI_CONFIG.memoryDuration;
                    this._squadLastKnownPos = { x: pPos.x, y: pPos.y || 0, z: pPos.z };
                    this._squadMemoryTimer = TACTICAL_AI_CONFIG.memoryDuration;

                    if (!ag.hasAcquiredTarget) {
                        ag.acquireTimer -= dt;
                        if (ag.acquireTimer <= 0) {
                            ag.hasAcquiredTarget = true;
                        }
                    }
                } else {
                    ag.hasAcquiredTarget = false;
                    ag.acquireTimer = TACTICAL_AI_CONFIG.acquisitionDelayMin +
                        Math.random() * (TACTICAL_AI_CONFIG.acquisitionDelayMax - TACTICAL_AI_CONFIG.acquisitionDelayMin);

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
                        ag.alertLevel = Math.max(ag.alertLevel, 0.55);
                    }
                    ag.alertLevel = Math.max(0, ag.alertLevel - dt * 0.16);
                }

                // 對槍節奏：在「螃蟹橫移」與「短暫定點架槍」間切換，避免無限滑冰
                if (ag.state === 'duel_strafe') {
                    ag.duelPhaseTimer -= dt;
                    if (ag.duelPhaseTimer <= 0) {
                        ag.isHoldingFireStance = !ag.isHoldingFireStance;
                        if (!ag.isHoldingFireStance) {
                            ag.strafeDir = Math.random() < 0.5 ? -1 : 1;
                            ag.duelPhaseTimer = 1.2 + Math.random() * 1.1;
                        } else {
                            ag.duelPhaseTimer = 0.65 + Math.random() * 0.65;
                        }
                    }
                } else if (ag.state !== 'cover_hold') {
                    ag.isHoldingFireStance = false;
                }

                const activeThreatPos = los ? pPos : (ag.lastKnownPlayerPos || null);
                const distToThreat = activeThreatPos
                    ? Math.hypot(activeThreatPos.x - s.position.x, activeThreatPos.z - s.position.z)
                    : Infinity;

                ag.stateTimer -= dt;
                if (ag.stateTimer <= 0 || !ag.tacticalMovePos) {
                    this._decideNextState(ag, playerAlive, los, distToThreat);
                    ag.stateTimer = 1.8 + Math.random() * 1.8;
                    ag.tacticalMovePos = this._computeTacticalMoveTarget(ag, activeThreatPos);
                }

                // 同步蹲姿給 soldier，讓 27 IK 模組正確蹲下
                s.isCrouching = ag.isCrouching;

                const sepVec = this._computeSeparation(ag, activeAgents);
                const moveRes = this._moveAndOrientSoldier(
                    ag,
                    ag.tacticalMovePos,
                    activeThreatPos,
                    los,
                    sepVec,
                    dt
                );

                const actualSpeed = moveRes && typeof moveRes.speed === 'number'
                    ? moveRes.speed
                    : (s.velocity ? Math.hypot(s.velocity.x || 0, s.velocity.z || 0) : 0);

                ag.speed = actualSpeed;
                ag.isMoving = actualSpeed > 0.12;
                ag.velocity = (moveRes && moveRes.velocity) || s.velocity || { x: 0, y: 0, z: 0 };
                ag.rightSpeed = moveRes && typeof moveRes.rightSpeed === 'number' ? moveRes.rightSpeed : 0;
                ag.isStrafing = Boolean(moveRes && moveRes.isStrafing);

                if (playerAlive && los && distToPlayer <= TACTICAL_AI_CONFIG.firingRange) {
                    ag.fireTimer -= dt;
                    if (ag.fireTimer <= 0) {
                        this._tryEnemyFirePlayer(ag, distToPlayer, pEye);
                        if (ag.burstRemaining > 1) {
                            ag.burstRemaining -= 1;
                            ag.fireTimer = TACTICAL_AI_CONFIG.shotIntervalBase +
                                Math.random() * TACTICAL_AI_CONFIG.shotIntervalJitter;
                        } else {
                            ag.burstRemaining = TACTICAL_AI_CONFIG.burstShotsMin +
                                Math.floor(Math.random() * (TACTICAL_AI_CONFIG.burstShotsMax - TACTICAL_AI_CONFIG.burstShotsMin + 1));
                            ag.fireTimer = TACTICAL_AI_CONFIG.burstCooldownBase +
                                Math.random() * TACTICAL_AI_CONFIG.burstCooldownJitter;
                        }
                    }
                } else {
                    ag.burstRemaining = 0;
                    ag.fireTimer = Math.max(ag.fireTimer, 0.25);
                }
            }
        }

        clearAgents() {
            this._agents.clear();
            this._squadLastKnownPos = null;
            this._squadMemoryTimer = 0;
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
