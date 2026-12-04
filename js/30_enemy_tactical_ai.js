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
        mediumCombatDist: 22.0,
        fovHalfAngleRad: (78 * Math.PI) / 180,
        alertedFovHalfAngleRad: (135 * Math.PI) / 180,
        memoryDuration: 6.5,
        acquisitionDelayMin: 0.22,
        acquisitionDelayMax: 0.48,
        burstShotsMin: 2,
        burstShotsMax: 4,
        shotIntervalBase: 0.16,
        shotIntervalJitter: 0.08,
        burstCooldownBase: 0.95,
        burstCooldownJitter: 0.45,
        baseDamageClose: 15,
        baseDamageMid: 10,
        baseDamageFar: 6,
        hitChanceBase: 0.44,
        hitChanceCloseBonus: 0.16,
        hitChanceFarPenalty: 0.20,
        hitChanceAdsPenalty: 0.14,
        hitChanceSlidePenalty: 0.20,
        hitChanceMovePenalty: 0.08,
        hitChanceCoverPenalty: 0.12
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
            this._flankToggle = 1;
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
                            this._alertNearbyAgents(origin, 42.0);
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
            this._agents.forEach((ag) => {
                if (!ag || ag.hp <= 0 || !ag.soldier || !ag.soldier.alive || !ag.soldier.position) return;
                if (horizontalDistSq(ag.soldier.position, soundPos) <= rSq) {
                    ag.alertLevel = clamp(ag.alertLevel + 0.45, 0, 1);
                    if (!ag.hasLineOfSight && !ag.lastKnownPlayerPos) {
                        ag.lastKnownPlayerPos = { x: soundPos.x, y: soundPos.y || 0, z: soundPos.z };
                        ag.memoryTimer = TACTICAL_AI_CONFIG.memoryDuration;
                        if (ag.state === 'patrol') {
                            ag.state = 'investigate';
                            ag.stateTimer = 2.4;
                        }
                    }
                }
            });
        }

        registerAgent(soldier, customHp) {
            if (!soldier || !soldier.id) return null;
            const hp = typeof customHp === 'number' && customHp > 0 ? customHp : TACTICAL_AI_CONFIG.defaultHp;
            const spawnPos = soldier.position
                ? { x: soldier.position.x, y: soldier.position.y || 0, z: soldier.position.z }
                : { x: 0, y: 0, z: -18 };

            const flankDir = this._flankToggle;
            this._flankToggle *= -1;

            const agent = {
                id: soldier.id,
                soldier: soldier,
                hp: hp,
                maxHp: hp,
                state: 'patrol',
                stateTimer: 1.2 + Math.random() * 1.8,
                fireTimer: 0.5 + Math.random() * 0.7,
                burstRemaining: 0,
                acquireTimer: 0,
                hasAcquiredTarget: false,
                alertLevel: 0,
                memoryTimer: 0,
                isCrouching: false,
                isMoving: false,
                speed: 0,
                velocity: { x: 0, y: 0, z: 0 },
                hasLineOfSight: false,
                flankDir: flankDir,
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
                state: ag.state,
                isCrouching: ag.isCrouching,
                isMoving: ag.isMoving,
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

            if (hitPoint && typeof hitPoint.x === 'number' && typeof hitPoint.z === 'number') {
                ag.lastKnownPlayerPos = {
                    x: hitPoint.x,
                    y: typeof hitPoint.y === 'number' ? hitPoint.y : 0,
                    z: hitPoint.z
                };
                ag.memoryTimer = TACTICAL_AI_CONFIG.memoryDuration;
            }

            const lowHp = ag.hp <= ag.maxHp * 0.45;
            ag.state = lowHp ? 'cover_hold' : 'flank';
            ag.stateTimer = lowHp ? 2.4 : 2.0;
            ag.isCrouching = lowHp;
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
            if (dx * dx + dz * dz < 1.2) return true;

            const yaw = typeof soldier.yaw === 'number' ? soldier.yaw : 0;
            const fwdX = -Math.sin(yaw);
            const fwdZ = -Math.cos(yaw);
            const len = Math.hypot(dx, dz) || 1;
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

        _computeTacticalMoveTarget(ag, pPos, dist) {
            const sPos = ag.soldier.position;
            const toPlayerX = pPos.x - sPos.x;
            const toPlayerZ = pPos.z - sPos.z;
            const len = Math.hypot(toPlayerX, toPlayerZ) || 1;
            const dirX = toPlayerX / len;
            const dirZ = toPlayerZ / len;
            const perpX = -dirZ * ag.flankDir;
            const perpZ = dirX * ag.flankDir;

            if (ag.state === 'patrol') {
                const t = performance.now ? performance.now() * 0.0005 : 0;
                const phase = t + (ag.id.charCodeAt(ag.id.length - 1) || 1);
                return {
                    x: ag.anchorPos.x + Math.cos(phase) * 3.5,
                    y: sPos.y || 0,
                    z: ag.anchorPos.z + Math.sin(phase) * 3.5
                };
            }

            if (ag.state === 'investigate') {
                return ag.lastKnownPlayerPos || { x: sPos.x, y: sPos.y || 0, z: sPos.z };
            }

            if (ag.state === 'flank') {
                const strafeDist = dist < TACTICAL_AI_CONFIG.closeCombatDist ? 4.2 : 6.8;
                const radialBias = dist > TACTICAL_AI_CONFIG.mediumCombatDist ? 2.4 : (dist < 7.0 ? -1.8 : 0.4);
                return {
                    x: sPos.x + perpX * strafeDist + dirX * radialBias,
                    y: sPos.y || 0,
                    z: sPos.z + perpZ * strafeDist + dirZ * radialBias
                };
            }

            if (ag.state === 'cover_hold' || ag.state === 'suppress') {
                return {
                    x: sPos.x + perpX * 1.4,
                    y: sPos.y || 0,
                    z: sPos.z + perpZ * 1.4
                };
            }

            // advance：保持合理交戰距離，不貼臉硬衝
            const desiredDist = TACTICAL_AI_CONFIG.mediumCombatDist * 0.65;
            const stepForward = dist > desiredDist ? Math.min(dist - desiredDist, 5.5) : -1.5;
            return {
                x: sPos.x + dirX * stepForward + perpX * 1.5,
                y: sPos.y || 0,
                z: sPos.z + dirZ * stepForward + perpZ * 1.5
            };
        }

        _decideNextState(ag, playerAlive, los, dist) {
            if (!playerAlive) {
                ag.state = 'patrol';
                ag.isCrouching = false;
                return;
            }

            if (!los && !ag.lastKnownPlayerPos) {
                ag.state = ag.alertLevel > 0.35 ? 'investigate' : 'patrol';
                ag.isCrouching = false;
                return;
            }

            if (!los && ag.lastKnownPlayerPos) {
                ag.state = dist > TACTICAL_AI_CONFIG.mediumCombatDist ? 'advance' : 'investigate';
                ag.isCrouching = false;
                return;
            }

            // 有視線時的戰術決策
            const hpRatio = ag.hp / Math.max(1, ag.maxHp);
            const roll = Math.random();

            if (hpRatio <= 0.4) {
                ag.state = roll < 0.65 ? 'cover_hold' : 'flank';
                ag.isCrouching = ag.state === 'cover_hold';
            } else if (dist <= TACTICAL_AI_CONFIG.closeCombatDist) {
                ag.state = roll < 0.55 ? 'flank' : 'suppress';
                ag.isCrouching = ag.state === 'suppress' && roll < 0.25;
            } else if (dist <= TACTICAL_AI_CONFIG.mediumCombatDist) {
                if (roll < 0.42) ag.state = 'flank';
                else if (roll < 0.75) ag.state = 'suppress';
                else ag.state = 'advance';
                ag.isCrouching = ag.state === 'suppress' && Math.random() < 0.45;
            } else {
                ag.state = roll < 0.65 ? 'advance' : 'flank';
                ag.isCrouching = false;
            }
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

            if (ag.state === 'suppress') {
                chance -= TACTICAL_AI_CONFIG.hitChanceCoverPenalty;
            }
            if (ag.isMoving) {
                chance -= TACTICAL_AI_CONFIG.hitChanceMovePenalty;
            }
            if (isPlayerAiming) {
                chance -= TACTICAL_AI_CONFIG.hitChanceAdsPenalty;
            }
            if (isPlayerSliding) {
                chance -= TACTICAL_AI_CONFIG.hitChanceSlidePenalty;
            }
            if (isPlayerMoving) {
                chance -= 0.05;
            }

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

        _fallbackMoveAndTurn(soldier, targetPos, dt, speedScale) {
            if (!soldier || !soldier.position || !targetPos) return { speed: 0, velocity: { x: 0, y: 0, z: 0 } };
            const dx = targetPos.x - soldier.position.x;
            const dz = targetPos.z - soldier.position.z;
            const dist = Math.hypot(dx, dz);

            const desiredYaw = Math.atan2(-dx, -dz);
            const curYaw = typeof soldier.yaw === 'number' ? soldier.yaw : 0;
            const diffYaw = normalizeAngleRad(desiredYaw - curYaw);
            const nextYaw = curYaw + clamp(diffYaw, -7.5 * dt, 7.5 * dt);
            soldier.yaw = nextYaw;

            if (dist < 0.85) {
                soldier.velocity = { x: 0, y: 0, z: 0 };
                return { speed: 0, velocity: soldier.velocity };
            }

            const baseSpeed = (soldier.isCrouching ? 1.85 : 3.1) * (speedScale || 1.0);
            const stepDist = Math.min(dist - 0.8, baseSpeed * dt);
            const vx = (dx / dist) * baseSpeed;
            const vz = (dz / dist) * baseSpeed;

            soldier.position.x += (dx / dist) * stepDist;
            soldier.position.z += (dz / dist) * stepDist;
            soldier.velocity = { x: vx, y: 0, z: vz };

            return { speed: baseSpeed, velocity: soldier.velocity };
        }

        update(deltaTime, playerCtx) {
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') {
                return;
            }

            const pPos = playerCtx && playerCtx.position ? playerCtx.position : { x: 0, y: 0, z: 24 };
            const pEye = playerCtx && playerCtx.eyePosition
                ? playerCtx.eyePosition
                : { x: pPos.x, y: (pPos.y || 0) + 1.6, z: pPos.z };
            const playerAlive = playerCtx && typeof playerCtx.alive === 'boolean' ? playerCtx.alive : true;

            const soldiers = this.soldierManager.getAllSoldiers();

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s || !s.alive || !s.position) continue;

                let ag = this._agents.get(s.id);
                if (!ag) {
                    ag = this.registerAgent(s, TACTICAL_AI_CONFIG.defaultHp);
                }
                if (!ag || ag.hp <= 0) continue;

                const dx = pPos.x - s.position.x;
                const dz = pPos.z - s.position.z;
                const dist = Math.hypot(dx, dz);

                const eyeFrom = {
                    x: s.position.x,
                    y: (s.position.y || 0) + (ag.isCrouching ? 1.15 : 1.52),
                    z: s.position.z
                };

                const alerted = ag.alertLevel > 0.2 || Boolean(ag.lastKnownPlayerPos);
                const inRange = playerAlive && dist <= TACTICAL_AI_CONFIG.detectionRange;
                const inFov = inRange && (dist <= 6.0 || this._isWithinFov(s, pEye, alerted));
                const los = inFov ? this._checkLineOfSight(eyeFrom, pEye) : false;

                ag.hasLineOfSight = los;

                if (los) {
                    ag.alertLevel = clamp(ag.alertLevel + dt * 2.5, 0, 1);
                    ag.lastKnownPlayerPos = { x: pPos.x, y: pPos.y || 0, z: pPos.z };
                    ag.memoryTimer = TACTICAL_AI_CONFIG.memoryDuration;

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
                    ag.alertLevel = Math.max(0, ag.alertLevel - dt * 0.18);
                }

                ag.stateTimer -= dt;
                if (!playerAlive || (!los && !ag.lastKnownPlayerPos && ag.stateTimer <= 0)) {
                    this._decideNextState(ag, playerAlive, false, dist);
                    ag.stateTimer = 1.6 + Math.random() * 1.8;
                    ag.tacticalMovePos = this._computeTacticalMoveTarget(ag, pPos, dist);
                } else if (ag.stateTimer <= 0) {
                    this._decideNextState(ag, playerAlive, los, dist);
                    ag.stateTimer = 1.4 + Math.random() * 1.8;
                    ag.tacticalMovePos = this._computeTacticalMoveTarget(ag, pPos, dist);
                }

                if (!ag.tacticalMovePos) {
                    ag.tacticalMovePos = this._computeTacticalMoveTarget(ag, pPos, dist);
                }

                const navTarget = ag.state === 'investigate' && ag.lastKnownPlayerPos
                    ? ag.lastKnownPlayerPos
                    : ag.tacticalMovePos;

                let moveRes = null;
                if (this.locomotion && typeof this.locomotion.updateSoldier === 'function') {
                    moveRes = this.locomotion.updateSoldier(s, dt, {
                        mode: ag.state,
                        targetPos: navTarget,
                        aimTarget: los ? pEye : (ag.lastKnownPlayerPos || navTarget),
                        hasLineOfSight: los,
                        isCrouching: ag.isCrouching
                    });
                } else {
                    moveRes = this._fallbackMoveAndTurn(s, navTarget, dt, ag.state === 'flank' ? 1.12 : 1.0);
                    if (los && typeof s.yaw === 'number') {
                        const aimYaw = Math.atan2(-(pEye.x - s.position.x), -(pEye.z - s.position.z));
                        const diff = normalizeAngleRad(aimYaw - s.yaw);
                        s.yaw = s.yaw + clamp(diff, -10.0 * dt, 10.0 * dt);
                    }
                }

                const actualSpeed = moveRes && typeof moveRes.speed === 'number'
                    ? moveRes.speed
                    : (s.velocity ? Math.hypot(s.velocity.x || 0, s.velocity.z || 0) : 0);

                ag.speed = actualSpeed;
                ag.isMoving = actualSpeed > 0.12;
                ag.velocity = (moveRes && moveRes.velocity) || s.velocity || { x: 0, y: 0, z: 0 };

                if (this.upperLowerIK && typeof this.upperLowerIK.updateSoldier === 'function') {
                    this.upperLowerIK.updateSoldier(s, dt, {
                        moveSpeed: actualSpeed,
                        isCrouching: ag.isCrouching,
                        aimTarget: pEye,
                        hasTarget: los || Boolean(ag.lastKnownPlayerPos)
                    });
                }

                // 點射與交戰冷卻管理
                if (playerAlive && los && dist <= TACTICAL_AI_CONFIG.firingRange) {
                    ag.fireTimer -= dt;
                    if (ag.fireTimer <= 0) {
                        this._tryEnemyFirePlayer(ag, dist, pEye);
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
            this._flankToggle = 1;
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
