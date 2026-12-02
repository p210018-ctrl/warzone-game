(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('27_enemy_upper_lower_ik.js requires 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;

    const PARAMETER_SET = Object.freeze({
        maximumTorsoYawRadians: 0.72,
        maximumHeadYawRadians: 0.52,
        minimumAimPitchRadians: -0.62,
        maximumAimPitchRadians: 0.62,
        torsoAimPitchRatio: 0.14,
        headAimPitchRatio: 0.64,
        aimSmoothingRate: 16.0,
        crabCounterYawGain: 0.94,

        standingShoulderElevation: 1.345,
        lowCrouchShoulderElevation: 1.00,
        upperArmAimPitchWeight: 0.36,
        upperArmTorsoYawWeight: 0.14,
        upperArmAbductionAngle: 0.065,
        lowCrouchUpperArmAbductionAngle: 0.01,
        ribCageHugDistance: 0.048,
        upperArmVerticalBobAmplitude: 0.015,
        lowCrouchBobScale: 0.28,
        foreArmAimPitchWeight: 0.28,
        wristPalmStabilizationGain: 0.56,
        foreArmSpringStiffness: 64.0,
        foreArmSpringDamping: 15.0,
        foreArmReboundGain: 0.19,

        lowCrouchPelvisDrop: -0.34,
        slidePelvisDrop: -0.22,
        pelvisVerticalBobAmplitude: 0.021,
        pelvisLateralSwayAmplitude: 0.022,
        pelvisYawSwayAmplitude: 0.068,
        pelvisRollSwayAmplitude: 0.048,

        forwardAggressiveLeanPitch: 0.15,
        lowCrouchSpineStraightness: 0.85,
        backwardWeightBackPitch: -0.095,
        backwardSpineArchPitch: -0.075,
        backwardProbeCadenceMultiplier: 1.32,
        backwardProbeStrideScale: 0.56,
        lowCrouchStrideScale: 0.54,
        crabStepSideSwingAngle: 0.26,
        crabStepCadenceMultiplier: 1.18,
        crabStepTorsoCounterGain: 0.92,

        kneeJointLocalY: -0.365,
        ankleJointLocalY: -0.345,
        standingThighAngle: -0.06,
        standingShinAngle: 0.10,
        standingAnkleFootAngle: -0.04,
        lowCrouchThighAngle: -1.16,
        lowCrouchShinAngle: 1.40,
        lowCrouchAnkleFootAngle: -0.24,

        fireRecoilImpulse: 0.14,
        fireRecoilDecayRate: 22.0,
        hitFlinchDecayRate: 16.0,
        hitFlinchPitchLimit: 0.20,
        hitFlinchYawLimit: 0.16,
        hitFlinchRollLimit: 0.12
    });

    function clampValue(value, minimumValue, maximumValue) {
        if (typeof value !== 'number' || Number.isNaN(value)) return minimumValue;
        if (value < minimumValue) return minimumValue;
        if (value > maximumValue) return maximumValue;
        return value;
    }

    function lerpValue(startValue, endValue, factor) {
        return startValue + (endValue - startValue) * factor;
    }

    function dampingAlpha(rate, deltaSeconds) {
        const safeRate = Math.max(0.001, rate);
        const safeDelta = clampValue(deltaSeconds, 0.0001, 0.1);
        return 1.0 - Math.exp(-safeRate * safeDelta);
    }

    function wrapRadians(angle) {
        let wrapped = angle;
        while (wrapped > Math.PI) wrapped -= Math.PI * 2.0;
        while (wrapped < -Math.PI) wrapped += Math.PI * 2.0;
        return wrapped;
    }

    function lerpRadians(currentAngle, targetAngle, factor) {
        const difference = wrapRadians(targetAngle - currentAngle);
        return wrapRadians(currentAngle + difference * factor);
    }

    function smoothThreshold(edgeStart, edgeEnd, inputValue) {
        const span = edgeEnd - edgeStart;
        if (Math.abs(span) < 1e-6) return inputValue >= edgeEnd ? 1.0 : 0.0;
        const normalized = clampValue((inputValue - edgeStart) / span, 0.0, 1.0);
        return normalized * normalized * (3.0 - 2.0 * normalized);
    }

    function findChildByTokens(rootObject, nameTokens) {
        if (!rootObject || !Array.isArray(rootObject.children)) return null;
        for (let index = 0; index < rootObject.children.length; index = index + 1) {
            const child = rootObject.children[index];
            if (!child) continue;
            const lowerName = String(child.name || '').toLowerCase();
            for (let tokenIndex = 0; tokenIndex < nameTokens.length; tokenIndex = tokenIndex + 1) {
                if (lowerName.indexOf(nameTokens[tokenIndex]) !== -1) {
                    return child;
                }
            }
            const nestedChild = findChildByTokens(child, nameTokens);
            if (nestedChild) return nestedChild;
        }
        return null;
    }

    function buildArmJointRig(armPivotGroup) {
        if (!armPivotGroup) {
            return {
                shoulderJointGroup: null,
                upperArmGroup: null,
                foreArmGroup: null,
                wristPalmGroup: null
            };
        }
        if (!armPivotGroup.userData) armPivotGroup.userData = {};
        if (armPivotGroup.userData.armJointRig) return armPivotGroup.userData.armJointRig;

        const upperArmGroup = findChildByTokens(
            armPivotGroup,
            ['upperjoint', 'upperarm', 'upper_arm']
        ) || armPivotGroup;

        const foreArmGroup = findChildByTokens(
            armPivotGroup,
            ['forearmjoint', 'forearm', 'fore_arm', 'lowerarm', 'lower_arm']
        ) || null;

        const wristPalmGroup = findChildByTokens(
            armPivotGroup,
            ['handjoint', 'handmesh', 'wrist', 'palm', 'hand']
        ) || null;

        const rig = {
            shoulderJointGroup: armPivotGroup,
            upperArmGroup: upperArmGroup,
            foreArmGroup: foreArmGroup,
            wristPalmGroup: wristPalmGroup,
            initialShoulderPosition: {
                x: armPivotGroup.position.x,
                y: armPivotGroup.position.y,
                z: armPivotGroup.position.z
            },
            initialUpperArmRotation: {
                x: upperArmGroup.rotation.x,
                y: upperArmGroup.rotation.y,
                z: upperArmGroup.rotation.z
            },
            initialForeArmRotation: foreArmGroup
                ? {
                    x: foreArmGroup.rotation.x,
                    y: foreArmGroup.rotation.y,
                    z: foreArmGroup.rotation.z
                }
                : { x: 0.0, y: 0.0, z: 0.0 },
            initialWristPalmRotation: wristPalmGroup
                ? {
                    x: wristPalmGroup.rotation.x,
                    y: wristPalmGroup.rotation.y,
                    z: wristPalmGroup.rotation.z
                }
                : { x: 0.0, y: 0.0, z: 0.0 }
        };

        armPivotGroup.userData.armJointRig = rig;
        return rig;
    }

    function buildLegJointRig(threeLibrary, legPivotGroup, sideName) {
        if (!legPivotGroup) {
            return {
                thighJointGroup: null,
                shinJointGroup: null,
                ankleFootGroup: null
            };
        }
        if (!legPivotGroup.userData) legPivotGroup.userData = {};
        if (legPivotGroup.userData.legJointRig) return legPivotGroup.userData.legJointRig;
        if (!threeLibrary) {
            return {
                thighJointGroup: legPivotGroup,
                shinJointGroup: null,
                ankleFootGroup: null
            };
        }

        const thighJointGroup = new threeLibrary.Group();
        thighJointGroup.name = (legPivotGroup.name || sideName || 'Leg') + '_ThighJoint';

        const shinJointGroup = new threeLibrary.Group();
        shinJointGroup.name = (legPivotGroup.name || sideName || 'Leg') + '_ShinJoint';
        shinJointGroup.position.set(0.0, PARAMETER_SET.kneeJointLocalY, 0.0);

        const ankleFootGroup = new threeLibrary.Group();
        ankleFootGroup.name = (legPivotGroup.name || sideName || 'Leg') + '_AnkleFootJoint';
        ankleFootGroup.position.set(0.0, PARAMETER_SET.ankleJointLocalY, 0.0);

        const children = Array.isArray(legPivotGroup.children) ? legPivotGroup.children.slice() : [];
        for (let index = 0; index < children.length; index = index + 1) {
            const child = children[index];
            if (!child) continue;
            const lowerName = String(child.name || '').toLowerCase();
            const localY = child.position && typeof child.position.y === 'number' ? child.position.y : 0.0;

            legPivotGroup.remove(child);

            const isFootOrBoot = localY <= -0.58
                || lowerName.indexOf('boot') !== -1
                || lowerName.indexOf('foot') !== -1
                || lowerName.indexOf('ankle') !== -1
                || lowerName.indexOf('toe') !== -1;

            const isShinOrKnee = !isFootOrBoot
                && (localY <= -0.22
                    || lowerName.indexOf('shin') !== -1
                    || lowerName.indexOf('calf') !== -1
                    || lowerName.indexOf('knee') !== -1);

            if (isFootOrBoot) {
                child.position.y = localY
                    - (PARAMETER_SET.kneeJointLocalY + PARAMETER_SET.ankleJointLocalY);
                ankleFootGroup.add(child);
            } else if (isShinOrKnee) {
                child.position.y = localY - PARAMETER_SET.kneeJointLocalY;
                shinJointGroup.add(child);
            } else {
                thighJointGroup.add(child);
            }
        }

        shinJointGroup.add(ankleFootGroup);
        thighJointGroup.add(shinJointGroup);
        legPivotGroup.add(thighJointGroup);

        const rig = {
            thighJointGroup: thighJointGroup,
            shinJointGroup: shinJointGroup,
            ankleFootGroup: ankleFootGroup
        };
        legPivotGroup.userData.legJointRig = rig;
        return rig;
    }

    function evaluateStepPhases(phaseRadians) {
        const cycleLength = Math.PI * 2.0;
        const normalized = (((phaseRadians / cycleLength) % 1.0) + 1.0) % 1.0;

        const isStancePhase = normalized < 0.5;
        const stanceProgress = isStancePhase ? normalized * 2.0 : 1.0;
        const swingProgress = !isStancePhase ? (normalized - 0.5) * 2.0 : 0.0;

        const heelStrikeWeight = 1.0 - smoothThreshold(0.0, 0.28, stanceProgress);
        const footRollWeight = smoothThreshold(0.16, 0.52, stanceProgress)
            * (1.0 - smoothThreshold(0.66, 0.94, stanceProgress));
        const toePushOffWeight = smoothThreshold(0.62, 1.0, stanceProgress);

        const swingLiftArc = Math.sin(swingProgress * Math.PI);
        const rearForefootProbeWeight = smoothThreshold(0.55, 0.95, swingProgress);

        return {
            isStancePhase: isStancePhase,
            stanceProgress: stanceProgress,
            swingProgress: swingProgress,
            heelStrikeWeight: heelStrikeWeight,
            footRollWeight: footRollWeight,
            toePushOffWeight: toePushOffWeight,
            swingLiftArc: swingLiftArc,
            rearForefootProbeWeight: rearForefootProbeWeight
        };
    }

    class EnemyUpperLowerIKSystem {
        constructor() {
            this.initialized = false;
            this.soldierManager = null;
            this._soldierStates = new Map();
            this._unsubscribers = [];
        }

        initialize(options) {
            const config = options || {};
            this.soldierManager = config.soldierManager || TacticalWarfare.EnemySoldierMesh || null;
            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }
            return this;
        }

        init(options) {
            return this.initialize(options);
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

            if (Events.ENEMY_HIT) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_HIT, (payload) => {
                        const soldierId = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!soldierId) return;
                        const damage = payload && typeof payload.damage === 'number' ? payload.damage : 25.0;
                        const intensity = clampValue(damage / 50.0, 0.2, 1.25);
                        const sideSign = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
                            ? clampValue(payload.hitDir.x, -1.0, 1.0)
                            : 0.0;
                        this.triggerHitFlinch(soldierId, intensity, sideSign);
                    })
                );
            }

            if (Events.ENEMY_KILL) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_KILL, (payload) => {
                        const soldierId = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (soldierId) this._soldierStates.delete(soldierId);
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this._soldierStates.clear();
                    })
                );
            }
        }

        _getOrCreateState(soldierId) {
            let state = this._soldierStates.get(soldierId);
            if (!state) {
                state = {
                    gaitPhase: Math.random() * Math.PI * 2.0,
                    movementBlend: 0.0,
                    lowCrouchBlend: 0.0,
                    slideBlend: 0.0,
                    forwardBlend: 0.0,
                    backwardBlend: 0.0,
                    lateralCrabBlend: 0.0,

                    torsoYawAngle: 0.0,
                    torsoPitchAngle: 0.0,
                    headYawAngle: 0.0,
                    headPitchAngle: 0.0,
                    aimPitchAngle: 0.0,

                    previousVelocityX: 0.0,
                    previousVelocityZ: 0.0,
                    filteredAccelX: 0.0,
                    filteredAccelZ: 0.0,

                    foreArmReboundPitch: 0.0,
                    foreArmReboundYaw: 0.0,
                    foreArmVelocityPitch: 0.0,
                    foreArmVelocityYaw: 0.0,

                    fireRecoilAmount: 0.0,
                    hitFlinchPitch: 0.0,
                    hitFlinchYaw: 0.0,
                    hitFlinchRoll: 0.0
                };
                this._soldierStates.set(soldierId, state);
            }
            return state;
        }

        triggerEnemyFireKick(soldierId) {
            if (!soldierId) return;
            const state = this._getOrCreateState(soldierId);
            state.fireRecoilAmount = clampValue(
                state.fireRecoilAmount + PARAMETER_SET.fireRecoilImpulse,
                0.0,
                0.38
            );
            state.foreArmVelocityPitch = clampValue(state.foreArmVelocityPitch + 1.65, -4.0, 4.0);
        }

        triggerHitFlinch(soldierId, intensityValue, directionSign) {
            if (!soldierId) return;
            const state = this._getOrCreateState(soldierId);
            const magnitude = clampValue(typeof intensityValue === 'number' ? intensityValue : 0.65, 0.15, 1.25);
            const sideSign = typeof directionSign === 'number' ? clampValue(directionSign, -1.0, 1.0) : 0.0;

            state.hitFlinchPitch = clampValue(
                state.hitFlinchPitch + PARAMETER_SET.hitFlinchPitchLimit * magnitude,
                -PARAMETER_SET.hitFlinchPitchLimit,
                PARAMETER_SET.hitFlinchPitchLimit
            );
            state.hitFlinchYaw = clampValue(
                state.hitFlinchYaw + sideSign * PARAMETER_SET.hitFlinchYawLimit * magnitude,
                -PARAMETER_SET.hitFlinchYawLimit,
                PARAMETER_SET.hitFlinchYawLimit
            );
            state.hitFlinchRoll = clampValue(
                state.hitFlinchRoll - sideSign * PARAMETER_SET.hitFlinchRollLimit * magnitude,
                -PARAMETER_SET.hitFlinchRollLimit,
                PARAMETER_SET.hitFlinchRollLimit
            );
        }

        _analyzeMovementIntent(soldier, context) {
            const velocity = context.moveVelocity || context.velocity || soldier.velocity || null;
            const velocityX = velocity && typeof velocity.x === 'number' ? velocity.x : 0.0;
            const velocityZ = velocity && typeof velocity.z === 'number' ? velocity.z : 0.0;
            const horizontalSpeed = Math.hypot(velocityX, velocityZ);

            const explicitSpeed = typeof context.moveSpeed === 'number' && !Number.isNaN(context.moveSpeed)
                ? Math.max(0.0, context.moveSpeed)
                : 0.0;
            const speed = horizontalSpeed > 0.05 ? horizontalSpeed : explicitSpeed;

            const isLowCrouching = Boolean(context.isCrouching || soldier.isCrouching);
            const isSliding = Boolean(context.isSliding || soldier.isSliding);

            const rootYaw = soldier.rootGroup
                && soldier.rootGroup.rotation
                && typeof soldier.rootGroup.rotation.y === 'number'
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0.0);

            let forwardSpeed = 0.0;
            let rightSpeed = 0.0;

            if (horizontalSpeed > 0.08) {
                const forwardAxisX = -Math.sin(rootYaw);
                const forwardAxisZ = -Math.cos(rootYaw);
                const rightAxisX = Math.cos(rootYaw);
                const rightAxisZ = -Math.sin(rootYaw);

                forwardSpeed = velocityX * forwardAxisX + velocityZ * forwardAxisZ;
                rightSpeed = velocityX * rightAxisX + velocityZ * rightAxisZ;
            } else if (speed > 0.08) {
                forwardSpeed = speed;
            }

            const isMoving = speed > 0.12 || isSliding;
            const isLateralCrabStep = isMoving
                && Math.abs(rightSpeed) > Math.max(0.18, Math.abs(forwardSpeed) * 0.65);
            const isBackwardProbeStep = isMoving && !isLateralCrabStep && forwardSpeed < -0.14;
            const isForwardTacticalCatWalk = isMoving && !isLateralCrabStep && !isBackwardProbeStep;

            return {
                velocityX: velocityX,
                velocityZ: velocityZ,
                speed: speed,
                forwardSpeed: forwardSpeed,
                rightSpeed: rightSpeed,
                isMoving: isMoving,
                isForwardTacticalCatWalk: isForwardTacticalCatWalk,
                isBackwardProbeStep: isBackwardProbeStep,
                isLateralCrabStep: isLateralCrabStep,
                isLowCrouching: isLowCrouching,
                isSliding: isSliding
            };
        }

        _updateInertialDynamics(state, deltaSeconds, intent) {
            const safeDelta = Math.max(0.006, deltaSeconds);

            state.fireRecoilAmount *= Math.exp(-PARAMETER_SET.fireRecoilDecayRate * safeDelta);
            const flinchDecay = Math.exp(-PARAMETER_SET.hitFlinchDecayRate * safeDelta);
            state.hitFlinchPitch *= flinchDecay;
            state.hitFlinchYaw *= flinchDecay;
            state.hitFlinchRoll *= flinchDecay;

            const rawAccelX = (intent.velocityX - state.previousVelocityX) / safeDelta;
            const rawAccelZ = (intent.velocityZ - state.previousVelocityZ) / safeDelta;
            state.previousVelocityX = intent.velocityX;
            state.previousVelocityZ = intent.velocityZ;

            const accelAlpha = dampingAlpha(16.0, safeDelta);
            state.filteredAccelX = lerpValue(state.filteredAccelX, rawAccelX, accelAlpha);
            state.filteredAccelZ = lerpValue(state.filteredAccelZ, rawAccelZ, accelAlpha);

            const targetForeArmPitch = clampValue(
                -state.filteredAccelZ * 0.020 + state.fireRecoilAmount * PARAMETER_SET.foreArmReboundGain,
                -0.22,
                0.22
            );
            const targetForeArmYaw = clampValue(
                -state.filteredAccelX * 0.018,
                -0.20,
                0.20
            );

            const forcePitch = (targetForeArmPitch - state.foreArmReboundPitch)
                * PARAMETER_SET.foreArmSpringStiffness
                - state.foreArmVelocityPitch * PARAMETER_SET.foreArmSpringDamping;

            const forceYaw = (targetForeArmYaw - state.foreArmReboundYaw)
                * PARAMETER_SET.foreArmSpringStiffness
                - state.foreArmVelocityYaw * PARAMETER_SET.foreArmSpringDamping;

            state.foreArmVelocityPitch = clampValue(state.foreArmVelocityPitch + forcePitch * safeDelta, -5.0, 5.0);
            state.foreArmVelocityYaw = clampValue(state.foreArmVelocityYaw + forceYaw * safeDelta, -5.0, 5.0);

            state.foreArmReboundPitch = clampValue(
                state.foreArmReboundPitch + state.foreArmVelocityPitch * safeDelta,
                -0.24,
                0.24
            );
            state.foreArmReboundYaw = clampValue(
                state.foreArmReboundYaw + state.foreArmVelocityYaw * safeDelta,
                -0.22,
                0.22
            );
        }

        _updatePelvisAndLegs(threeLibrary, soldier, state, deltaSeconds, intent) {
            const blendAlpha = dampingAlpha(12.0, deltaSeconds);
            const fastAlpha = dampingAlpha(15.0, deltaSeconds);

            state.movementBlend = lerpValue(state.movementBlend, intent.isMoving ? 1.0 : 0.0, blendAlpha);
            state.lowCrouchBlend = lerpValue(state.lowCrouchBlend, intent.isLowCrouching ? 1.0 : 0.0, blendAlpha);
            state.slideBlend = lerpValue(state.slideBlend, intent.isSliding ? 1.0 : 0.0, fastAlpha);
            state.forwardBlend = lerpValue(state.forwardBlend, intent.isForwardTacticalCatWalk ? 1.0 : 0.0, blendAlpha);
            state.backwardBlend = lerpValue(state.backwardBlend, intent.isBackwardProbeStep ? 1.0 : 0.0, blendAlpha);
            state.lateralCrabBlend = lerpValue(state.lateralCrabBlend, intent.isLateralCrabStep ? 1.0 : 0.0, blendAlpha);

            const normalizedSpeed = clampValue(intent.speed / 4.2, 0.0, 1.4);
            let stepCadence = 3.6 + normalizedSpeed * 4.8;
            if (intent.isBackwardProbeStep) {
                stepCadence *= PARAMETER_SET.backwardProbeCadenceMultiplier;
            } else if (intent.isLateralCrabStep) {
                stepCadence *= PARAMETER_SET.crabStepCadenceMultiplier;
            } else if (intent.isLowCrouching) {
                stepCadence *= 0.88;
            }

            if (intent.isMoving && state.movementBlend > 0.02) {
                state.gaitPhase += stepCadence * deltaSeconds * (0.35 + 0.65 * state.movementBlend);
            }

            const leftStep = evaluateStepPhases(state.gaitPhase);
            const rightStep = evaluateStepPhases(state.gaitPhase + Math.PI);

            const crouchDropY = PARAMETER_SET.lowCrouchPelvisDrop * state.lowCrouchBlend;
            const slideDropY = PARAMETER_SET.slidePelvisDrop * state.slideBlend;

            const bobScale = (1.0 - (1.0 - PARAMETER_SET.lowCrouchBobScale) * state.lowCrouchBlend)
                * state.movementBlend;
            const verticalBounceY = Math.abs(Math.sin(state.gaitPhase))
                * PARAMETER_SET.pelvisVerticalBobAmplitude
                * bobScale;

            const lateralSwayX = Math.sin(state.gaitPhase)
                * PARAMETER_SET.pelvisLateralSwayAmplitude
                * state.movementBlend;
            const pelvisYaw = Math.sin(state.gaitPhase)
                * PARAMETER_SET.pelvisYawSwayAmplitude
                * state.movementBlend;
            const pelvisRoll = -Math.cos(state.gaitPhase)
                * PARAMETER_SET.pelvisRollSwayAmplitude
                * state.movementBlend;

            const spineStraightFactor = 1.0 - PARAMETER_SET.lowCrouchSpineStraightness * state.lowCrouchBlend;
            const forwardLeanPitch = PARAMETER_SET.forwardAggressiveLeanPitch
                * state.forwardBlend
                * state.movementBlend
                * spineStraightFactor;
            const backwardLeanPitch = PARAMETER_SET.backwardWeightBackPitch
                * state.backwardBlend
                * state.movementBlend
                * (1.0 - 0.5 * state.lowCrouchBlend);
            const crabYaw = intent.isLateralCrabStep
                ? clampValue(intent.rightSpeed * 0.16, -0.22, 0.22) * state.lateralCrabBlend
                : 0.0;

            if (soldier.bodyPivot) {
                const targetPelvisY = crouchDropY + slideDropY - verticalBounceY;
                const targetPelvisPitch = forwardLeanPitch
                    + backwardLeanPitch
                    + 0.30 * state.slideBlend
                    + state.hitFlinchPitch * 0.35;
                const targetPelvisYaw = pelvisYaw + crabYaw;
                const targetPelvisRoll = pelvisRoll + state.hitFlinchRoll * 0.35;

                soldier.bodyPivot.position.x = lerpValue(soldier.bodyPivot.position.x, lateralSwayX, fastAlpha);
                soldier.bodyPivot.position.y = lerpValue(soldier.bodyPivot.position.y, targetPelvisY, fastAlpha);
                soldier.bodyPivot.position.z = lerpValue(soldier.bodyPivot.position.z, 0.0, fastAlpha);

                soldier.bodyPivot.rotation.x = lerpValue(soldier.bodyPivot.rotation.x, targetPelvisPitch, blendAlpha);
                soldier.bodyPivot.rotation.y = lerpValue(soldier.bodyPivot.rotation.y, targetPelvisYaw, blendAlpha);
                soldier.bodyPivot.rotation.z = lerpValue(soldier.bodyPivot.rotation.z, targetPelvisRoll, blendAlpha);
            }

            const strideScale = intent.isBackwardProbeStep
                ? PARAMETER_SET.backwardProbeStrideScale
                : (intent.isLowCrouching ? PARAMETER_SET.lowCrouchStrideScale : 1.0);
            const stepAmplitude = clampValue(0.12 + normalizedSpeed * 0.24, 0.12, 0.38)
                * strideScale
                * state.movementBlend;
            const jointAlpha = dampingAlpha(15.0, deltaSeconds);

            const applySingleLeg = (legPivotGroup, stepData, sideSign, sideName) => {
                if (!legPivotGroup) return;
                const legRig = buildLegJointRig(threeLibrary, legPivotGroup, sideName);

                const baseThighAngle = lerpValue(
                    PARAMETER_SET.standingThighAngle,
                    PARAMETER_SET.lowCrouchThighAngle,
                    state.lowCrouchBlend
                );
                const baseShinAngle = lerpValue(
                    PARAMETER_SET.standingShinAngle,
                    PARAMETER_SET.lowCrouchShinAngle,
                    state.lowCrouchBlend
                );
                const baseAnkleFootAngle = lerpValue(
                    PARAMETER_SET.standingAnkleFootAngle,
                    PARAMETER_SET.lowCrouchAnkleFootAngle,
                    state.lowCrouchBlend
                );

                let targetThighAngle = baseThighAngle;
                let targetShinAngle = baseShinAngle;
                let targetAnkleFootAngle = baseAnkleFootAngle;
                let targetLegRollZ = 0.0;

                if (intent.isLateralCrabStep && state.lateralCrabBlend > 0.05) {
                    const stepRightSign = intent.rightSpeed >= 0.0 ? 1.0 : -1.0;
                    const leadFactor = stepData.swingLiftArc;
                    const followFactor = stepData.footRollWeight + stepData.toePushOffWeight * 0.5;

                    if (stepRightSign > 0.0) {
                        targetLegRollZ = sideSign > 0.0
                            ? -PARAMETER_SET.crabStepSideSwingAngle * leadFactor * state.lateralCrabBlend
                            : -PARAMETER_SET.crabStepSideSwingAngle * 0.55 * followFactor * state.lateralCrabBlend;
                    } else {
                        targetLegRollZ = sideSign < 0.0
                            ? PARAMETER_SET.crabStepSideSwingAngle * leadFactor * state.lateralCrabBlend
                            : PARAMETER_SET.crabStepSideSwingAngle * 0.55 * followFactor * state.lateralCrabBlend;
                    }

                    targetThighAngle = baseThighAngle - stepData.swingLiftArc * 0.22 * state.lateralCrabBlend;
                    targetShinAngle = baseShinAngle + stepData.swingLiftArc * 0.36 * state.lateralCrabBlend;
                    targetAnkleFootAngle = baseAnkleFootAngle - stepData.swingLiftArc * 0.14 * state.lateralCrabBlend;
                } else if (intent.isBackwardProbeStep && state.backwardBlend > 0.05) {
                    const probeLift = stepData.isStancePhase
                        ? 0.0
                        : stepData.swingLiftArc * stepAmplitude * 0.76;
                    const probeReachBack = stepData.isStancePhase
                        ? 0.0
                        : stepData.rearForefootProbeWeight * 0.16 * state.backwardBlend;

                    targetThighAngle = baseThighAngle + probeLift - probeReachBack;
                    targetShinAngle = baseShinAngle + (stepData.isStancePhase
                        ? stepData.heelStrikeWeight * 0.20 * state.backwardBlend
                        : (0.28 + stepData.swingLiftArc * 0.40) * state.backwardBlend);
                    targetAnkleFootAngle = baseAnkleFootAngle
                        + stepData.rearForefootProbeWeight * 0.10 * state.backwardBlend
                        - stepData.toePushOffWeight * 0.18 * state.backwardBlend;
                } else {
                    const swingAngle = stepData.isStancePhase
                        ? lerpValue(0.28, -0.24, stepData.stanceProgress) * stepAmplitude
                        : lerpValue(-0.24, 0.28, stepData.swingProgress) * stepAmplitude;

                    targetThighAngle = baseThighAngle
                        - swingAngle
                        - (stepData.isStancePhase ? 0.0 : stepData.swingLiftArc * 0.14 * state.movementBlend);
                    targetShinAngle = baseShinAngle + (stepData.isStancePhase
                        ? stepData.heelStrikeWeight * 0.18 * state.movementBlend
                            + stepData.footRollWeight * 0.10 * state.movementBlend
                        : (0.22 + stepData.swingLiftArc * 0.42) * state.movementBlend);
                    targetAnkleFootAngle = baseAnkleFootAngle
                        + stepData.heelStrikeWeight * 0.13 * state.movementBlend
                        - stepData.toePushOffWeight * 0.22 * state.movementBlend;
                }

                legPivotGroup.rotation.x = lerpValue(legPivotGroup.rotation.x, 0.0, jointAlpha);
                legPivotGroup.rotation.z = lerpValue(legPivotGroup.rotation.z, targetLegRollZ, jointAlpha);

                if (legRig.thighJointGroup) {
                    legRig.thighJointGroup.rotation.x = lerpValue(
                        legRig.thighJointGroup.rotation.x,
                        targetThighAngle,
                        jointAlpha
                    );
                }
                if (legRig.shinJointGroup) {
                    legRig.shinJointGroup.rotation.x = lerpValue(
                        legRig.shinJointGroup.rotation.x,
                        targetShinAngle,
                        jointAlpha
                    );
                }
                if (legRig.ankleFootGroup) {
                    legRig.ankleFootGroup.rotation.x = lerpValue(
                        legRig.ankleFootGroup.rotation.x,
                        targetAnkleFootAngle,
                        jointAlpha
                    );
                }
            };

            applySingleLeg(soldier.leftLegPivot, leftStep, -1.0, 'LeftLeg');
            applySingleLeg(soldier.rightLegPivot, rightStep, 1.0, 'RightLeg');
        }

        _updateTorsoHeadAndArms(soldier, state, deltaSeconds, context) {
            const hasAimTarget = Boolean(context.hasTarget && context.aimTarget);
            const position = soldier.position || (soldier.rootGroup && soldier.rootGroup.position) || null;
            const baseYaw = soldier.rootGroup
                && soldier.rootGroup.rotation
                && typeof soldier.rootGroup.rotation.y === 'number'
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0.0);

            let desiredTorsoYaw = 0.0;
            let desiredHeadYaw = 0.0;
            let desiredAimPitch = 0.0;

            if (hasAimTarget && position) {
                const originX = position.x;
                const originY = (typeof position.y === 'number' ? position.y : 0.0)
                    + lerpValue(
                        PARAMETER_SET.standingShoulderElevation,
                        PARAMETER_SET.lowCrouchShoulderElevation,
                        state.lowCrouchBlend
                    )
                    - PARAMETER_SET.slidePelvisDrop * state.slideBlend;
                const originZ = position.z;

                const deltaX = context.aimTarget.x - originX;
                const deltaY = context.aimTarget.y - originY;
                const deltaZ = context.aimTarget.z - originZ;
                const horizontalDistance = Math.max(0.05, Math.hypot(deltaX, deltaZ));

                const worldYaw = Math.atan2(-deltaX, -deltaZ);
                const relativeYaw = wrapRadians(worldYaw - baseYaw);

                desiredTorsoYaw = clampValue(
                    relativeYaw * 0.65,
                    -PARAMETER_SET.maximumTorsoYawRadians,
                    PARAMETER_SET.maximumTorsoYawRadians
                );
                desiredHeadYaw = clampValue(
                    relativeYaw - desiredTorsoYaw,
                    -PARAMETER_SET.maximumHeadYawRadians,
                    PARAMETER_SET.maximumHeadYawRadians
                );
                desiredAimPitch = clampValue(
                    Math.atan2(deltaY, horizontalDistance),
                    PARAMETER_SET.minimumAimPitchRadians,
                    PARAMETER_SET.maximumAimPitchRadians
                );
            }

            const aimAlpha = dampingAlpha(PARAMETER_SET.aimSmoothingRate, deltaSeconds);
            state.torsoYawAngle = lerpRadians(state.torsoYawAngle, desiredTorsoYaw, aimAlpha);
            state.headYawAngle = lerpRadians(state.headYawAngle, desiredHeadYaw, aimAlpha);
            state.aimPitchAngle = lerpValue(state.aimPitchAngle, desiredAimPitch, aimAlpha);
            state.torsoPitchAngle = lerpValue(
                state.torsoPitchAngle,
                desiredAimPitch * PARAMETER_SET.torsoAimPitchRatio,
                aimAlpha
            );
            state.headPitchAngle = lerpValue(
                state.headPitchAngle,
                desiredAimPitch * PARAMETER_SET.headAimPitchRatio,
                aimAlpha
            );

            const pelvisYaw = soldier.bodyPivot
                && soldier.bodyPivot.rotation
                && typeof soldier.bodyPivot.rotation.y === 'number'
                ? soldier.bodyPivot.rotation.y
                : 0.0;
            const counterCrabYaw = -pelvisYaw
                * PARAMETER_SET.crabStepTorsoCounterGain
                * PARAMETER_SET.crabCounterYawGain;
            const backwardArchPitch = PARAMETER_SET.backwardSpineArchPitch
                * state.backwardBlend
                * state.movementBlend;

            if (soldier.torsoMesh) {
                soldier.torsoMesh.rotation.y = clampValue(
                    state.torsoYawAngle + counterCrabYaw + state.hitFlinchYaw * 0.40,
                    -Math.PI * 0.6,
                    Math.PI * 0.6
                );
                soldier.torsoMesh.rotation.x = clampValue(
                    state.torsoPitchAngle + backwardArchPitch - state.hitFlinchPitch * 0.35 - state.fireRecoilAmount * 0.15,
                    -0.7,
                    0.7
                );
                soldier.torsoMesh.rotation.z = clampValue(state.hitFlinchRoll * 0.35, -0.35, 0.35);
            }

            if (soldier.headGroup) {
                soldier.headGroup.rotation.y = clampValue(
                    state.torsoYawAngle + state.headYawAngle + state.hitFlinchYaw * 0.25,
                    -Math.PI * 0.7,
                    Math.PI * 0.7
                );
                soldier.headGroup.rotation.x = clampValue(
                    state.headPitchAngle - state.hitFlinchPitch * 0.40,
                    -0.8,
                    0.8
                );
                soldier.headGroup.rotation.z = clampValue(state.hitFlinchRoll * 0.40, -0.35, 0.35);
            }

            if (soldier.weaponHoldGroup) {
                const holdAlpha = dampingAlpha(20.0, deltaSeconds);
                const pitchLift = -state.aimPitchAngle;
                soldier.weaponHoldGroup.position.y = lerpValue(
                    soldier.weaponHoldGroup.position.y,
                    1.345 + Math.sin(pitchLift) * 0.09 + state.fireRecoilAmount * 0.035,
                    holdAlpha
                );
                soldier.weaponHoldGroup.rotation.x = lerpValue(
                    soldier.weaponHoldGroup.rotation.x,
                    pitchLift - state.fireRecoilAmount * 0.36 + state.foreArmReboundPitch * 0.25,
                    holdAlpha
                );
                soldier.weaponHoldGroup.rotation.y = lerpValue(
                    soldier.weaponHoldGroup.rotation.y,
                    -0.05 + state.torsoYawAngle * 0.20 + state.foreArmReboundYaw * 0.22,
                    holdAlpha
                );
            }

            const upperBobScale = (1.0 - (1.0 - PARAMETER_SET.lowCrouchBobScale) * state.lowCrouchBlend)
                * state.movementBlend;
            const shoulderBobY = Math.sin(state.gaitPhase * 2.0)
                * PARAMETER_SET.upperArmVerticalBobAmplitude
                * upperBobScale;
            const armAlpha = dampingAlpha(16.0, deltaSeconds);

            const applyArm = (armPivotGroup, sideSign) => {
                if (!armPivotGroup) return;
                const armRig = buildArmJointRig(armPivotGroup);
                const basePos = armRig.initialShoulderPosition;

                const targetShoulderX = basePos.x
                    - sideSign * PARAMETER_SET.ribCageHugDistance * state.lowCrouchBlend;
                const targetShoulderY = basePos.y + shoulderBobY;

                armRig.shoulderJointGroup.position.x = lerpValue(
                    armRig.shoulderJointGroup.position.x,
                    targetShoulderX,
                    armAlpha
                );
                armRig.shoulderJointGroup.position.y = lerpValue(
                    armRig.shoulderJointGroup.position.y,
                    targetShoulderY,
                    armAlpha
                );
                armRig.shoulderJointGroup.position.z = basePos.z;

                const abductionRollZ = sideSign * lerpValue(
                    PARAMETER_SET.upperArmAbductionAngle,
                    PARAMETER_SET.lowCrouchUpperArmAbductionAngle,
                    state.lowCrouchBlend
                );

                if (armRig.upperArmGroup) {
                    const targetUpperPitch = armRig.initialUpperArmRotation.x
                        - state.aimPitchAngle * PARAMETER_SET.upperArmAimPitchWeight
                        - state.fireRecoilAmount * 0.16;
                    const targetUpperYaw = armRig.initialUpperArmRotation.y
                        + state.torsoYawAngle * PARAMETER_SET.upperArmTorsoYawWeight;
                    const targetUpperRoll = armRig.initialUpperArmRotation.z + abductionRollZ;

                    armRig.upperArmGroup.rotation.x = lerpValue(
                        armRig.upperArmGroup.rotation.x,
                        targetUpperPitch,
                        armAlpha
                    );
                    armRig.upperArmGroup.rotation.y = lerpValue(
                        armRig.upperArmGroup.rotation.y,
                        targetUpperYaw,
                        armAlpha
                    );
                    armRig.upperArmGroup.rotation.z = lerpValue(
                        armRig.upperArmGroup.rotation.z,
                        targetUpperRoll,
                        armAlpha
                    );
                }

                if (armRig.foreArmGroup) {
                    const targetForeArmPitch = armRig.initialForeArmRotation.x
                        - state.aimPitchAngle * PARAMETER_SET.foreArmAimPitchWeight
                        - state.fireRecoilAmount * 0.24
                        + state.foreArmReboundPitch;
                    const targetForeArmYaw = armRig.initialForeArmRotation.y
                        + state.foreArmReboundYaw * 0.65;

                    armRig.foreArmGroup.rotation.x = lerpValue(
                        armRig.foreArmGroup.rotation.x,
                        targetForeArmPitch,
                        armAlpha
                    );
                    armRig.foreArmGroup.rotation.y = lerpValue(
                        armRig.foreArmGroup.rotation.y,
                        targetForeArmYaw,
                        armAlpha
                    );
                }

                if (armRig.wristPalmGroup) {
                    const targetWristPitch = armRig.initialWristPalmRotation.x
                        - state.foreArmReboundPitch * PARAMETER_SET.wristPalmStabilizationGain;
                    const targetWristYaw = armRig.initialWristPalmRotation.y
                        - state.foreArmReboundYaw * PARAMETER_SET.wristPalmStabilizationGain;

                    armRig.wristPalmGroup.rotation.x = lerpValue(
                        armRig.wristPalmGroup.rotation.x,
                        targetWristPitch,
                        armAlpha
                    );
                    armRig.wristPalmGroup.rotation.y = lerpValue(
                        armRig.wristPalmGroup.rotation.y,
                        targetWristYaw,
                        armAlpha
                    );
                }
            };

            applyArm(soldier.rightArmPivot, 1.0);
            applyArm(soldier.leftArmPivot, -1.0);
        }

        updateSoldier(soldier, deltaTime, ikContext) {
            const threeLibrary = global.THREE;
            if (!threeLibrary || !soldier || !soldier.alive || !soldier.rootGroup) return;

            const safeDelta = clampValue(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const context = ikContext || {};
            const state = this._getOrCreateState(soldier.id);

            const intent = this._analyzeMovementIntent(soldier, context);
            this._updateInertialDynamics(state, safeDelta, intent);
            this._updatePelvisAndLegs(threeLibrary, soldier, state, safeDelta, intent);
            this._updateTorsoHeadAndArms(soldier, state, safeDelta, context);
        }

        updateBatch(deltaTime, contextsByIdOrList) {
            if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') return;
            const soldiers = this.soldierManager.getAllSoldiers();
            if (!Array.isArray(soldiers)) return;

            const isMap = contextsByIdOrList && typeof contextsByIdOrList.get === 'function';
            const isArray = Array.isArray(contextsByIdOrList);

            for (let index = 0; index < soldiers.length; index = index + 1) {
                const soldier = soldiers[index];
                if (!soldier || !soldier.alive) continue;

                let context = null;
                if (isMap) {
                    context = contextsByIdOrList.get(soldier.id) || null;
                } else if (isArray) {
                    context = contextsByIdOrList.find(
                        (item) => item && (item.id === soldier.id || item.soldierId === soldier.id)
                    ) || null;
                }
                this.updateSoldier(soldier, deltaTime, context);
            }
        }

        dispose() {
            for (let index = 0; index < this._unsubscribers.length; index = index + 1) {
                if (typeof this._unsubscribers[index] === 'function') {
                    this._unsubscribers[index]();
                }
            }
            this._unsubscribers = [];
            this._soldierStates.clear();
            this.initialized = false;
        }
    }

    const instance = new EnemyUpperLowerIKSystem();
    const moduleExport = {
        EnemyUpperLowerIKClass: EnemyUpperLowerIKSystem,
        instance: instance,
        UPPER_LOWER_IK_CONFIG: PARAMETER_SET
    };

    TacticalWarfare.EnemyUpperLowerIK = instance;
    TacticalWarfare.registerModule('27_enemy_upper_lower_ik', moduleExport);
})(window);
