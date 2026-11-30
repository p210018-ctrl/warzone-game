/**
 * ============================================================================
 * 25_player_movement.js
 * 第一人稱戰術移動、衝刺滑鏟、趴下、飛撲、跳躍重力與碰撞滑行控制器
 * ============================================================================
 */
(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('25_player_movement.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const MOVEMENT_CONFIG = Object.freeze({
        walkSpeed: 6.2,
        sprintSpeed: 9.6,
        crouchSpeed: 3.3,
        proneSpeed: 1.85,
        adsSpeedScale: 0.68,
        slideInitialSpeed: 12.2,
        slideDuration: 0.62,
        slideCooldown: 0.85,
        diveInitialSpeed: 13.8,
        diveUpVelocity: 4.8,
        diveMaxDuration: 0.95,
        diveCooldown: 1.15,
        jumpVelocity: 7.4,
        gravity: 20.5,
        playerRadius: 0.45,
        standHeight: 1.75,
        crouchHeight: 1.12,
        proneHeight: 0.52,
        eyeHeightStand: 1.68,
        eyeHeightCrouch: 1.02,
        eyeHeightSlide: 0.62,
        eyeHeightProne: 0.44,
        eyeHeightDive: 0.72,
        arenaHalfExtent: 36.0,
        spawnPosition: Object.freeze({ x: 0, y: 0, z: 24 })
    });

    function clamp(val, minVal, maxVal) {
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    class PlayerMovement {
        constructor() {
            this.initialized = false;
            this.physics = null;
            this.terrain = null;
            this.inputSystem = null;
            this.camera = null;

            this.position = {
                x: MOVEMENT_CONFIG.spawnPosition.x,
                y: MOVEMENT_CONFIG.spawnPosition.y,
                z: MOVEMENT_CONFIG.spawnPosition.z
            };
            this.velocity = { x: 0, y: 0, z: 0 };

            this.yaw = 0;
            this.pitch = 0;
            this.roll = 0;
            this.currentEyeHeight = MOVEMENT_CONFIG.eyeHeightStand;

            this.isGrounded = true;
            this.isSprinting = false;
            this.isCrouching = false;
            this.isProne = false;
            this.isSliding = false;
            this.isDiving = false;
            this.isAiming = false;
            this.stamina = 100;

            this._slideTimer = 0;
            this._slideCooldownTimer = 0;
            this._slideDirX = 0;
            this._slideDirZ = -1;

            this._diveTimer = 0;
            this._diveCooldownTimer = 0;
            this._diveDirX = 0;
            this._diveDirZ = -1;
            this._diveElapsed = 0;

            this._jumpPressedPrev = false;
            this._crouchPressedPrev = false;
            this._pronePressedPrev = false;
            this._divePressedPrev = false;

            this._unsubscribers = [];
        }

        init(options) {
            const opts = options || {};
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.terrain = opts.terrain || TacticalWarfare.MapTerrainGround || null;
            this.inputSystem =
                opts.inputSystem ||
                TacticalWarfare.MultiTouchController ||
                TacticalWarfare.InputSystem ||
                null;
            this.camera =
                opts.camera ||
                (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getCamera()) ||
                null;

            this.resetToSpawn();

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

            if (Events.GAME_START) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_START, () => {
                        const ctrl = this.inputSystem || TacticalWarfare.MultiTouchController;
                        if (ctrl) {
                            ctrl.enabled = true;
                            if (typeof ctrl.setTouchUIVisible === 'function') {
                                ctrl.setTouchUIVisible(true);
                            } else if (ctrl.uiLayer && ctrl.uiLayer.classList) {
                                ctrl.uiLayer.classList.add('tw-touch-visible');
                            }
                        }
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this.resetToSpawn();
                    })
                );
            }

            if (Events.WEAPON_AIM_CHANGE) {
                this._unsubscribers.push(
                    EventBus.on(Events.WEAPON_AIM_CHANGE, (payload) => {
                        if (payload && typeof payload.aiming === 'boolean') {
                            this.isAiming = payload.aiming;
                        }
                    })
                );
            }

            if (Events.EXPLOSION_TRIGGERED) {
                this._unsubscribers.push(
                    EventBus.on(Events.EXPLOSION_TRIGGERED, (payload) => {
                        if (!payload || !payload.position) return;
                        this._applyExplosionImpulse(payload.position, payload.radius || 8.5);
                    })
                );
            }
        }

        resetToSpawn() {
            this.position.x = MOVEMENT_CONFIG.spawnPosition.x;
            this.position.z = MOVEMENT_CONFIG.spawnPosition.z;
            this.position.y = this._getGroundY(this.position.x, this.position.z, 0);

            this.velocity.x = 0;
            this.velocity.y = 0;
            this.velocity.z = 0;

            this.yaw = 0;
            this.pitch = 0;
            this.roll = 0;
            this.currentEyeHeight = MOVEMENT_CONFIG.eyeHeightStand;

            this.isGrounded = true;
            this.isSprinting = false;
            this.isCrouching = false;
            this.isProne = false;
            this.isSliding = false;
            this.isDiving = false;
            this.stamina = 100;

            this._slideTimer = 0;
            this._slideCooldownTimer = 0;
            this._diveTimer = 0;
            this._diveCooldownTimer = 0;
            this._diveElapsed = 0;
            this._jumpPressedPrev = false;
            this._crouchPressedPrev = false;
            this._pronePressedPrev = false;
            this._divePressedPrev = false;

            const ctrl = this.inputSystem || TacticalWarfare.MultiTouchController;
            if (ctrl && typeof ctrl.setCrouchToggled === 'function') {
                ctrl.setCrouchToggled(false);
            }

            this._syncState(0);
        }

        _getGroundY(x, z, fallbackY) {
            if (this.terrain && typeof this.terrain.getHeightAt === 'function') {
                return this.terrain.getHeightAt(x, z);
            }
            if (this.physics && typeof this.physics.getGroundHeightAt === 'function') {
                return this.physics.getGroundHeightAt(x, z, fallbackY || 0);
            }
            return typeof fallbackY === 'number' ? fallbackY : 0;
        }

        _applyExplosionImpulse(origin, radius) {
            const dx = this.position.x - origin.x;
            const dy = (this.position.y + 1.0) - origin.y;
            const dz = this.position.z - origin.z;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (dist >= radius || dist < 0.001) return;

            const falloff = 1 - dist / radius;
            const push = 9.5 * falloff;
            this.velocity.x += (dx / dist) * push;
            this.velocity.z += (dz / dist) * push;
            this.velocity.y = Math.max(this.velocity.y, 4.2 * falloff);
            this.isGrounded = false;
            this.isProne = false;
            this.isDiving = false;
        }

        _consumePress(ctrl, key) {
            if (!ctrl) return false;
            if (typeof ctrl.consumeActionPress === 'function') {
                if (ctrl.consumeActionPress(key)) return true;
            }
            if (ctrl.pressedQueue && ctrl.pressedQueue[key]) {
                ctrl.pressedQueue[key] = false;
                return true;
            }
            return false;
        }

        _readInputSnapshot(overrideInput) {
            if (overrideInput) {
                return overrideInput;
            }

            const ctrl = this.inputSystem || TacticalWarfare.MultiTouchController;
            if (ctrl) {
                if (ctrl.moveVector && ctrl.lookDelta && ctrl.actions) {
                    const dx = typeof ctrl.lookDelta.dx === 'number' ? ctrl.lookDelta.dx : 0;
                    const dy = typeof ctrl.lookDelta.dy === 'number' ? ctrl.lookDelta.dy : 0;
                    ctrl.lookDelta.dx = 0;
                    ctrl.lookDelta.dy = 0;

                    const jumpHeld = Boolean(ctrl.actions.jump);
                    const jumpQueued = this._consumePress(ctrl, 'jump');
                    const jumpTriggered = jumpQueued || (jumpHeld && !this._jumpPressedPrev);
                    this._jumpPressedPrev = jumpHeld;

                    const crouchHeld = Boolean(ctrl.actions.crouch);
                    const crouchQueued = this._consumePress(ctrl, 'crouchToggle') || this._consumePress(ctrl, 'crouch');
                    const crouchTriggered = crouchQueued || (crouchHeld && !this._crouchPressedPrev);
                    this._crouchPressedPrev = crouchHeld;

                    const proneHeld = Boolean(ctrl.actions.prone);
                    const proneQueued = this._consumePress(ctrl, 'proneToggle') || this._consumePress(ctrl, 'prone');
                    const proneTriggered = proneQueued || (proneHeld && !this._pronePressedPrev);
                    this._pronePressedPrev = proneHeld;

                    const diveHeld = Boolean(ctrl.actions.dive || ctrl.actions.dolphinDive);
                    const diveQueued = this._consumePress(ctrl, 'dive') || this._consumePress(ctrl, 'dolphinDive');
                    const diveTriggered = diveQueued || (diveHeld && !this._divePressedPrev);
                    this._divePressedPrev = diveHeld;

                    return {
                        moveX: typeof ctrl.moveVector.x === 'number' ? ctrl.moveVector.x : 0,
                        moveY: typeof ctrl.moveVector.y === 'number' ? ctrl.moveVector.y : 0,
                        lookDeltaX: dx,
                        lookDeltaY: dy,
                        sprint: Boolean(ctrl.actions.sprint),
                        crouch: crouchHeld,
                        crouchTriggered: crouchTriggered,
                        prone: proneHeld,
                        proneTriggered: proneTriggered,
                        diveTriggered: diveTriggered,
                        jumpTriggered: jumpTriggered
                    };
                }

                if (typeof ctrl.getState === 'function') {
                    return ctrl.getState();
                }
            }

            return {
                moveX: 0,
                moveY: 0,
                lookDeltaX: 0,
                lookDeltaY: 0,
                sprint: false,
                crouch: false,
                crouchTriggered: false,
                prone: false,
                proneTriggered: false,
                diveTriggered: false,
                jumpTriggered: false
            };
        }

        _getColliderHeight() {
            if (this.isProne) return MOVEMENT_CONFIG.proneHeight;
            if (this.isDiving || this.isSliding || this.isCrouching) return MOVEMENT_CONFIG.crouchHeight;
            return MOVEMENT_CONFIG.standHeight;
        }

        _getStepHeight() {
            if (this.isProne || this.isDiving) return 0.16;
            if (this.isSliding || this.isCrouching) return 0.22;
            return 0.32;
        }

        _startDive(dirX, dirZ) {
            this.isDiving = true;
            this.isSliding = false;
            this.isCrouching = false;
            this.isProne = false;
            this.isSprinting = false;
            this.isGrounded = false;

            this._diveTimer = MOVEMENT_CONFIG.diveMaxDuration;
            this._diveCooldownTimer = MOVEMENT_CONFIG.diveCooldown;
            this._diveElapsed = 0;
            this._diveDirX = dirX;
            this._diveDirZ = dirZ;

            this.velocity.x = dirX * MOVEMENT_CONFIG.diveInitialSpeed;
            this.velocity.z = dirZ * MOVEMENT_CONFIG.diveInitialSpeed;
            this.velocity.y = MOVEMENT_CONFIG.diveUpVelocity;
            this.stamina = Math.max(0, this.stamina - 18);

            const ctrl = this.inputSystem || TacticalWarfare.MultiTouchController;
            if (ctrl && typeof ctrl.setCrouchToggled === 'function') {
                ctrl.setCrouchToggled(false);
            }
        }

        update(deltaTime, overrideInput) {
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const inp = this._readInputSnapshot(overrideInput);

            const sens = GameState && typeof GameState.get === 'function'
                ? clamp(GameState.get('settings.sensitivity', 1.0), 0.1, 4.0)
                : 1.0;
            const aimSensScale = this.isAiming ? 0.58 : 1.0;
            const lookScale = 0.0032 * sens * aimSensScale;

            const lookX = typeof inp.lookDeltaX === 'number' ? inp.lookDeltaX : 0;
            const lookY = typeof inp.lookDeltaY === 'number' ? inp.lookDeltaY : 0;

            this.yaw -= lookX * lookScale;
            this.pitch = clamp(this.pitch - lookY * lookScale, -Math.PI * 0.47, Math.PI * 0.47);

            if (typeof this.inputSystem?.consumeLookDelta === 'function') {
                this.inputSystem.consumeLookDelta();
            }

            const forwardX = -Math.sin(this.yaw);
            const forwardZ = -Math.cos(this.yaw);
            const rightX = Math.cos(this.yaw);
            const rightZ = -Math.sin(this.yaw);

            const moveForward = clamp(typeof inp.moveY === 'number' ? inp.moveY : 0, -1, 1);
            const moveRight = clamp(typeof inp.moveX === 'number' ? inp.moveX : 0, -1, 1);

            let wishX = forwardX * moveForward + rightX * moveRight;
            let wishZ = forwardZ * moveForward + rightZ * moveRight;
            const wishLen = Math.sqrt(wishX * wishX + wishZ * wishZ);
            if (wishLen > 1) {
                wishX /= wishLen;
                wishZ /= wishLen;
            }

            const moveDirX = wishLen > 0.05 ? wishX / wishLen : forwardX;
            const moveDirZ = wishLen > 0.05 ? wishZ / wishLen : forwardZ;

            if (this._slideCooldownTimer > 0) {
                this._slideCooldownTimer = Math.max(0, this._slideCooldownTimer - dt);
            }
            if (this._diveCooldownTimer > 0) {
                this._diveCooldownTimer = Math.max(0, this._diveCooldownTimer - dt);
            }

            const ctrl = this.inputSystem || TacticalWarfare.MultiTouchController;
            const crouchJustPressed = Boolean(inp.crouchTriggered);
            const proneJustPressed = Boolean(inp.proneTriggered);
            const diveJustPressed = Boolean(inp.diveTriggered);
            const jumpJustPressed = Boolean(inp.jumpTriggered);

            // 1. 飛撲觸發
            if (
                diveJustPressed &&
                !this.isDiving &&
                this._diveCooldownTimer <= 0 &&
                this.stamina >= 12 &&
                (this.isSprinting || wishLen > 0.25)
            ) {
                this._startDive(moveDirX, moveDirZ);
            }

            // 2. 趴下切換
            if (proneJustPressed) {
                if (this.isProne) {
                    this.isProne = false;
                    this.isCrouching = true;
                    if (ctrl && typeof ctrl.setCrouchToggled === 'function') {
                        ctrl.setCrouchToggled(true);
                    }
                } else {
                    this.isProne = true;
                    this.isCrouching = false;
                    this.isSliding = false;
                    this.isDiving = false;
                    this.isSprinting = false;
                    if (ctrl && typeof ctrl.setCrouchToggled === 'function') {
                        ctrl.setCrouchToggled(false);
                    }
                }
            }

            // 3. 蹲下／滑鏟切換
            if (crouchJustPressed) {
                if (this.isProne) {
                    this.isProne = false;
                    this.isCrouching = true;
                    if (ctrl && typeof ctrl.setCrouchToggled === 'function') {
                        ctrl.setCrouchToggled(true);
                    }
                } else if (this.isDiving) {
                    this.isDiving = false;
                    this.isCrouching = true;
                    if (ctrl && typeof ctrl.setCrouchToggled === 'function') {
                        ctrl.setCrouchToggled(true);
                    }
                } else if (this.isCrouching || this.isSliding) {
                    this.isCrouching = false;
                    this.isSliding = false;
                    if (ctrl && typeof ctrl.setCrouchToggled === 'function') {
                        ctrl.setCrouchToggled(false);
                    }
                } else if (this.isGrounded && this.isSprinting && wishLen > 0.25 && this._slideCooldownTimer <= 0) {
                    this.isSliding = true;
                    this.isCrouching = true;
                    this.isSprinting = false;
                    this._slideTimer = MOVEMENT_CONFIG.slideDuration;
                    this._slideCooldownTimer = MOVEMENT_CONFIG.slideCooldown;
                    this._slideDirX = wishX / wishLen;
                    this._slideDirZ = wishZ / wishLen;
                    if (ctrl && typeof ctrl.setCrouchToggled === 'function') {
                        ctrl.setCrouchToggled(true);
                    }
                } else {
                    this.isCrouching = true;
                    this.isSliding = false;
                    if (ctrl && typeof ctrl.setCrouchToggled === 'function') {
                        ctrl.setCrouchToggled(true);
                    }
                }
            }

            // 4. 跳躍／起身
            if (jumpJustPressed) {
                if (this.isProne) {
                    this.isProne = false;
                    this.isCrouching = true;
                    if (ctrl && typeof ctrl.setCrouchToggled === 'function') {
                        ctrl.setCrouchToggled(true);
                    }
                } else if (this.isGrounded && !this.isSliding && !this.isDiving) {
                    if (this.isCrouching && ctrl && typeof ctrl.setCrouchToggled === 'function') {
                        ctrl.setCrouchToggled(false);
                    }
                    this.isCrouching = false;
                    this.isGrounded = false;
                    this.velocity.y = MOVEMENT_CONFIG.jumpVelocity;
                }
            }

            // 5. 衝刺與體力更新
            const wantsSprint =
                Boolean(inp.sprint) &&
                moveForward > 0.15 &&
                !this.isCrouching &&
                !this.isProne &&
                !this.isSliding &&
                !this.isDiving &&
                !this.isAiming &&
                this.stamina > 3;

            if (wantsSprint) {
                this.isSprinting = true;
                this.stamina = Math.max(0, this.stamina - 22 * dt);
            } else {
                this.isSprinting = false;
                if (!this.isDiving) {
                    this.stamina = Math.min(100, this.stamina + 16 * dt);
                }
            }

            // 6. 移動速度與狀態推進
            if (this.isDiving) {
                this._diveTimer -= dt;
                this._diveElapsed += dt;
                const diveDecay = clamp(this._diveTimer / MOVEMENT_CONFIG.diveMaxDuration, 0.25, 1);
                const diveHorizSpeed = MOVEMENT_CONFIG.diveInitialSpeed * diveDecay;
                this.velocity.x = this._diveDirX * diveHorizSpeed;
                this.velocity.z = this._diveDirZ * diveHorizSpeed;

                if (this._diveTimer <= 0) {
                    this.isDiving = false;
                    this.isProne = true;
                }
            } else if (this.isSliding) {
                this._slideTimer -= dt;
                const slideRatio = clamp(this._slideTimer / MOVEMENT_CONFIG.slideDuration, 0, 1);
                const slideSpeed = lerp(MOVEMENT_CONFIG.walkSpeed, MOVEMENT_CONFIG.slideInitialSpeed, slideRatio);
                this.velocity.x = this._slideDirX * slideSpeed;
                this.velocity.z = this._slideDirZ * slideSpeed;
                if (this._slideTimer <= 0) {
                    this.isSliding = false;
                    this.isCrouching = false;
                    if (ctrl && typeof ctrl.setCrouchToggled === 'function') {
                        ctrl.setCrouchToggled(false);
                    }
                }
            } else {
                let targetSpeed = MOVEMENT_CONFIG.walkSpeed;
                if (this.isSprinting) {
                    targetSpeed = MOVEMENT_CONFIG.sprintSpeed;
                } else if (this.isProne) {
                    targetSpeed = MOVEMENT_CONFIG.proneSpeed;
                } else if (this.isCrouching) {
                    targetSpeed = MOVEMENT_CONFIG.crouchSpeed;
                }
                if (this.isAiming) {
                    targetSpeed *= MOVEMENT_CONFIG.adsSpeedScale;
                }

                const targetVx = wishX * targetSpeed;
                const targetVz = wishZ * targetSpeed;
                const accel = this.isGrounded ? (this.isProne ? 10 : 14) : 5;
                const blend = 1 - Math.exp(-accel * dt);
                this.velocity.x = lerp(this.velocity.x, targetVx, blend);
                this.velocity.z = lerp(this.velocity.z, targetVz, blend);
            }

            const wasDiving = this.isDiving;
            const colliderHeight = this._getColliderHeight();
            const stepHeight = this._getStepHeight();

            // 7. 物理碰撞移動
            if (this.physics && typeof this.physics.moveCharacter === 'function') {
                const physRes = this.physics.moveCharacter(this, {
                    dt: dt,
                    radius: MOVEMENT_CONFIG.playerRadius,
                    height: colliderHeight,
                    stepHeight: stepHeight
                });
                if (physRes && physRes.landed && wasDiving) {
                    this.isDiving = false;
                    this.isProne = true;
                    this.velocity.x *= 0.35;
                    this.velocity.z *= 0.35;
                }
            } else {
                if (!this.isGrounded) {
                    this.velocity.y -= MOVEMENT_CONFIG.gravity * dt;
                }

                let nextX = this.position.x + this.velocity.x * dt;
                let nextZ = this.position.z + this.velocity.z * dt;

                const maxBound = MOVEMENT_CONFIG.arenaHalfExtent;
                nextX = clamp(nextX, -maxBound, maxBound);
                nextZ = clamp(nextZ, -maxBound, maxBound);

                if (this.physics && typeof this.physics.resolveCircleSlide === 'function') {
                    const resolved = this.physics.resolveCircleSlide(
                        nextX,
                        nextZ,
                        this.position.y,
                        MOVEMENT_CONFIG.playerRadius
                    );
                    if (resolved) {
                        nextX = resolved.x;
                        nextZ = resolved.z;
                    }
                }

                this.position.x = nextX;
                this.position.z = nextZ;

                const groundY = this._getGroundY(this.position.x, this.position.z, this.position.y);
                this.position.y += this.velocity.y * dt;

                if (this.position.y <= groundY) {
                    this.position.y = groundY;
                    this.velocity.y = 0;
                    this.isGrounded = true;
                    if (wasDiving) {
                        this.isDiving = false;
                        this.isProne = true;
                        this.velocity.x *= 0.35;
                        this.velocity.z *= 0.35;
                    }
                } else if (this.position.y > groundY + 0.05) {
                    this.isGrounded = false;
                }
            }

            if (this.isGrounded && this.isDiving && this._diveElapsed > 0.18) {
                this.isDiving = false;
                this.isProne = true;
            }

            // 8. 視角高度與飛撲／趴下姿態傾斜
            let targetEye = MOVEMENT_CONFIG.eyeHeightStand;
            let targetRoll = 0;
            let pitchOffset = 0;

            if (this.isDiving) {
                targetEye = MOVEMENT_CONFIG.eyeHeightDive;
                pitchOffset = -0.22;
                targetRoll = Math.sin(this._diveElapsed * 10) * 0.14;
            } else if (this.isProne) {
                targetEye = MOVEMENT_CONFIG.eyeHeightProne;
                pitchOffset = -0.05;
                targetRoll = 0;
            } else if (this.isSliding) {
                targetEye = MOVEMENT_CONFIG.eyeHeightSlide;
                targetRoll = -0.08;
            } else if (this.isCrouching) {
                targetEye = MOVEMENT_CONFIG.eyeHeightCrouch;
            }

            this.currentEyeHeight = lerp(this.currentEyeHeight, targetEye, 1 - Math.exp(-14 * dt));
            this.roll = lerp(this.roll, targetRoll, 1 - Math.exp(-12 * dt));

            if (this.camera) {
                this.camera.position.set(
                    this.position.x,
                    this.position.y + this.currentEyeHeight,
                    this.position.z
                );
                this.camera.rotation.order = 'YXZ';
                this.camera.rotation.y = this.yaw;
                this.camera.rotation.x = clamp(this.pitch + pitchOffset, -Math.PI * 0.48, Math.PI * 0.48);
                this.camera.rotation.z = this.roll;
            }

            const horizSpeed = Math.sqrt(
                this.velocity.x * this.velocity.x + this.velocity.z * this.velocity.z
            );
            const speedRatio = clamp(horizSpeed / MOVEMENT_CONFIG.sprintSpeed, 0, 1.3);

            this._syncState(speedRatio);

            return {
                position: { x: this.position.x, y: this.position.y, z: this.position.z },
                eyePosition: {
                    x: this.position.x,
                    y: this.position.y + this.currentEyeHeight,
                    z: this.position.z
                },
                forward: {
                    x: -Math.sin(this.yaw) * Math.cos(this.pitch),
                    y: Math.sin(this.pitch),
                    z: -Math.cos(this.yaw) * Math.cos(this.pitch)
                },
                speedRatio: speedRatio,
                isGrounded: this.isGrounded,
                isSprinting: this.isSprinting,
                isCrouching: this.isCrouching,
                isProne: this.isProne,
                isSliding: this.isSliding,
                isDiving: this.isDiving
            };
        }

        _syncState(speedRatio) {
            if (!GameState || typeof GameState.patch !== 'function') return;
            GameState.patch('player', {
                position: { x: this.position.x, y: this.position.y, z: this.position.z },
                yaw: this.yaw,
                pitch: this.pitch,
                stamina: this.stamina,
                isGrounded: this.isGrounded,
                isSprinting: this.isSprinting,
                isCrouching: this.isCrouching,
                isProne: this.isProne,
                isSliding: this.isSliding,
                isDiving: this.isDiving,
                speedRatio: speedRatio
            }, true);
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.initialized = false;
        }
    }

    const playerMovementInstance = new PlayerMovement();

    const moduleExport = {
        PlayerMovementClass: PlayerMovement,
        instance: playerMovementInstance,
        MOVEMENT_CONFIG: MOVEMENT_CONFIG
    };

    TacticalWarfare.PlayerMovement = playerMovementInstance;
    TacticalWarfare.registerModule('25_player_movement', moduleExport);
})(window);
