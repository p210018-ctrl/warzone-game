(function (global) {
  'use strict';

  const TacticalWarfare = global.TacticalWarfare;
  if (!TacticalWarfare) {
    throw new Error('27_enemy_upper_lower_ik.js requires 01_event_bus_state.js');
  }

  const Events = TacticalWarfare.Events || {};
  const EventBus = TacticalWarfare.EventBus;

  const DEG2RAD = Math.PI / 180.0;

  const IK_CONFIG = Object.freeze({
    standingShoulderY: 1.24,
    crouchShoulderY: 1.02,

    baseLowPelvisY: -0.06,
    crouchPelvisY: -0.22,
    slidePelvisY: -0.25,
    pelvisBobAmp: 0.036,
    pelvisSwayXAmp: 0.028,
    pelvisPushZAmp: 0.036,
    pelvisYawAmp: 0.115,
    pelvisRollAmp: 0.055,

    torsoForwardLeanBaseRad: -10.5 * DEG2RAD,
    torsoForwardLeanMoveRad: -12.0 * DEG2RAD,

    legSpreadHalfAngleRad: 16.0 * DEG2RAD,
    legTwistOutRad: 6.0 * DEG2RAD,

    cadenceBase: 3.40,
    cadenceSpeedGain: 1.95,
    crouchCadenceMult: 0.96,
    backwardCadenceMult: 0.96,
    backwardStrideScale: 0.85,
    crouchStrideScale: 0.88,

    // 橫向戰術拼步節奏與判定（與 37_main_bootstrap 對齊）
    crabCadenceMult: 1.32,
    crabMinLateralSpeed: 0.24,
    crabLateralToForwardRatio: 0.45,
    crabForwardSwingScale: 0.28,

    // 橫向戰術步態核心參數（對齊參考視頻：寬站距、強蹬伸、快收腿、重心壓實）
    crabBaseSpreadAddRad: 6.5 * DEG2RAD,       // 橫移時站姿微寬，更有格鬥/戰術穩定感
    crabMinMidlineClearanceRad: 4.0 * DEG2RAD, // 嚴格防交叉穿模鎖
    crabLeadStepOutRollRad: 0.44,              // 前導腳大步外跨
    crabTrailPushOffRollRad: 0.19,             // 後隨腳反方向蹬地推開
    crabTrailGatherRollRad: 0.24,              // 後隨腳後半拍快速併攏

    crabLeadLiftThighRad: 0.34,                // 前導腳提膝高度
    crabLeadLiftKneeRad: -0.44,                // 前導腳提膝收折小腿
    crabLeadCatchThighRad: 0.09,               // 落地瞬間吸震屈髖
    crabLeadCatchKneeRad: -0.14,               // 落地瞬間吸震屈膝

    crabTrailPushThighRad: -0.16,              // 後隨腳蹬地時髖部微伸
    crabTrailPushKneeRad: 0.28,                // 後隨腳蹬地時膝蓋明顯伸直發力
    crabTrailGatherThighRad: 0.28,             // 後隨腳快收時提膝離地
    crabTrailGatherKneeRad: -0.38,             // 後隨腳快收時折膝不拖地

    // 前後錯步與髖部順向偏轉（消除僵硬紙片感）
    crabSagittalStaggerRad: 0.13,              // 前導腳微前、後隨腳微後
    crabHipTurnYRad: 0.22,                     // 雙腿朝移動方向外旋，膝蓋順向腳尖
    crabPelvisYawMaxRad: 0.24,                 // 骨盆順向偏轉（有上身骨骼時全額啟用，無上身骨骼時自動收斂）
    crabUpperCounterYawRatio: 0.86,            // 上半身反向補償鎖靶比例

    // 重心轉移與踩地吸震
    crabPelvisSwayAmp: 0.072,                  // 明確的橫向重心壓向支撐腳
    crabPelvisPlantDropAmp: 0.032,             // 踩實瞬間下沉緩衝，避免飄浮感
    crabPelvisLiftAmp: 0.012,                  // 蹬起最高點微升
    crabPelvisRollAmp: 0.052,                  // 骨盆隨重心微傾
    crabPelvisLeanExtraRad: -4.0 * DEG2RAD,    // 橫移時重心更壓低前傾

    thighBaseRad: 48.0 * DEG2RAD,
    thighMoveBiasRad: 4.0 * DEG2RAD,
    thighPushBackRad: 86.0 * DEG2RAD,
    thighSwingAmpRad: 36.0 * DEG2RAD,

    kneeAngleRad: -44.0 * DEG2RAD,
    kneePushExtendRad: 42.0 * DEG2RAD,
    kneeSwingAddRad: -38.0 * DEG2RAD,

    ankleBaseRad: 42.0 * DEG2RAD,
    crouchHipDelta: 8.0 * DEG2RAD,
    crouchKneeDelta: -4.0 * DEG2RAD,
    crouchAnkleDelta: -3.0 * DEG2RAD,

    fireKickImpulse: 0.10,
    fireKickDecay: 20.0,
    flinchDecay: 15.0,
    flinchPitchCap: 0.18,
    flinchYawCap: 0.15,
    flinchRollCap: 0.12
  });

  function clampNum(val, min, max) {
    if (typeof val !== 'number' || Number.isNaN(val)) return min;
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  function lerpNum(a, b, t) {
    return a + (b - a) * t;
  }

  function expAlpha(rate, dt) {
    const r = Math.max(0.001, rate);
    const d = clampNum(dt, 0.0001, 0.1);
    return 1.0 - Math.exp(-r * d);
  }

  function smoothstep01(edge0, edge1, x) {
    const span = edge1 - edge0;
    if (Math.abs(span) < 1e-6) return x >= edge1 ? 1.0 : 0.0;
    const n = clampNum((x - edge0) / span, 0.0, 1.0);
    return n * n * (3.0 - 2.0 * n);
  }

  function computeCompactStepDelta(st, dt, loc) {
    if (!st || !loc || !loc.isMoving || st.moveBlend <= 0.01) {
      return 0.0;
    }

    const speedNorm = clampNum(loc.speed / 3.0, 0.68, 1.55);
    let cadence = IK_CONFIG.cadenceBase + speedNorm * IK_CONFIG.cadenceSpeedGain;

    if (loc.isBackward) {
      cadence *= IK_CONFIG.backwardCadenceMult;
    } else if (loc.isCrab || st.crabBlend > 0.35) {
      cadence *= lerpNum(1.0, IK_CONFIG.crabCadenceMult, st.crabBlend);
    } else if (loc.isCrouching) {
      cadence *= IK_CONFIG.crouchCadenceMult;
    }

    const briskEntryFactor = 0.96 + 0.04 * st.moveBlend;
    return cadence * dt * briskEntryFactor;
  }

  /**
   * 進階四階段戰術橫向拼步（對齊現代戰術射擊遊戲橫移發力節奏）：
   * - cycleU in [0.00, 0.46)：前導腳快提膝跨出，後隨腳用力向反方向蹬地伸直推進。
   * - cycleU in [0.46, 0.56)：雙腳短暫共撐，前導腳踩實屈膝緩衝，重心壓向前導腳。
   * - cycleU in [0.56, 0.94)：前導腳踩穩拉回骨盆，後隨腳快速提膝離地並向中線併攏（不交叉）。
   * - cycleU in [0.94, 1.00)：後隨腳落地緩衝，準備下一拍蹬伸。
   */
  function computeCrabShuffleMotion(phase, rightSpeed, forwardSpeed, speedScale, baseThigh, baseKnee, sideSign) {
    const twoPi = Math.PI * 2.0;
    const cycleU = (((phase / twoPi) % 1.0) + 1.0) % 1.0;
    const effectiveRightSpeed = Math.abs(rightSpeed) > 1e-4 ? rightSpeed : 1.0;
    const rightDir = effectiveRightSpeed >= 0.0 ? 1.0 : -1.0;
    const amp = clampNum(speedScale, 0.60, 1.28);

    // 1. 前導腳跨出與懸空曲線（快提、實踩）
    const leadStepOut = cycleU < 0.48
      ? smoothstep01(0.02, 0.44, cycleU)
      : (1.0 - smoothstep01(0.52, 0.96, cycleU));

    const leadLiftT = smoothstep01(0.0, 0.44, cycleU);
    const leadLift = (cycleU < 0.45)
      ? Math.pow(Math.sin(leadLiftT * Math.PI), 0.72)
      : 0.0;

    // 落地瞬間緩衝脈衝（約在 cycleU = 0.45~0.62）
    const leadPlantWave = smoothstep01(0.40, 0.50, cycleU) * (1.0 - smoothstep01(0.52, 0.68, cycleU));

    // 2. 後隨腳蹬伸推進與快收併步曲線
    const trailPushWave = (cycleU < 0.52)
      ? Math.sin(smoothstep01(0.02, 0.50, cycleU) * Math.PI)
      : 0.0;

    const trailGatherT = smoothstep01(0.52, 0.95, cycleU);
    const trailLift = (cycleU >= 0.50 && cycleU < 0.96)
      ? Math.pow(Math.sin(trailGatherT * Math.PI), 0.70)
      : 0.0;

    const trailGatherWave = (cycleU >= 0.50)
      ? Math.sin(smoothstep01(0.52, 0.98, cycleU) * Math.PI)
      : 0.0;

    // 後隨腳落地微震（cycleU 接近 0.95~1.0 或 0.0~0.08）
    const trailPlantWave = smoothstep01(0.88, 0.98, cycleU) + (1.0 - smoothstep01(0.0, 0.10, cycleU));

    const isRightLeg = sideSign > 0.0;
    const isLeadingLeg = (rightDir > 0.0 && isRightLeg) || (rightDir < 0.0 && !isRightLeg);

    let spreadDeltaRollZ = 0.0;
    let thighDeltaX = 0.0;
    let shinDeltaX = 0.0;
    let hipTwistDeltaY = -rightDir * IK_CONFIG.crabHipTurnYRad * amp;

    // 前後錯步：前導腳略偏前（+），後隨腳略偏後（-），配合斜向移動速度微調
    const fwdBias = clampNum(forwardSpeed * 0.08, -0.16, 0.16) * IK_CONFIG.crabForwardSwingScale;

    if (isLeadingLeg) {
      spreadDeltaRollZ = rightDir * IK_CONFIG.crabLeadStepOutRollRad * leadStepOut * amp;
      thighDeltaX = IK_CONFIG.crabLeadLiftThighRad * leadLift * amp
        + IK_CONFIG.crabLeadCatchThighRad * leadPlantWave * amp
        + IK_CONFIG.crabSagittalStaggerRad * (0.45 + 0.55 * leadStepOut) * amp
        + fwdBias;
      shinDeltaX = IK_CONFIG.crabLeadLiftKneeRad * leadLift * amp
        + IK_CONFIG.crabLeadCatchKneeRad * leadPlantWave * amp;
      // 前導腳跨出時腳尖更朝移動方向外展
      hipTwistDeltaY += -rightDir * 0.10 * leadStepOut * amp;
    } else {
      // 前半拍向反方向蹬地推開，後半拍向移動方向快收併攏
      spreadDeltaRollZ = (-rightDir * IK_CONFIG.crabTrailPushOffRollRad * trailPushWave * amp)
        + (rightDir * IK_CONFIG.crabTrailGatherRollRad * trailGatherWave * amp);

      thighDeltaX = IK_CONFIG.crabTrailPushThighRad * trailPushWave * amp
        + IK_CONFIG.crabTrailGatherThighRad * trailLift * amp
        - IK_CONFIG.crabSagittalStaggerRad * (0.35 + 0.65 * trailPushWave) * amp
        - fwdBias;

      shinDeltaX = IK_CONFIG.crabTrailPushKneeRad * trailPushWave * amp
        + IK_CONFIG.crabTrailGatherKneeRad * trailLift * amp;

      // 後隨腳蹬地時微內扣發力，收腿時回正
      hipTwistDeltaY += rightDir * 0.06 * trailPushWave * amp;
    }

    // 骨盆重心轉移：前導腳跨出並踩實時，骨盆明確壓向前導腳；後腳併攏時回中
    const weightShiftWave = smoothstep01(0.18, 0.54, cycleU) - smoothstep01(0.68, 0.98, cycleU) * 0.65;
    const pelvisSwayX = rightDir * IK_CONFIG.crabPelvisSwayAmp * (weightShiftWave - 0.15) * amp;

    // 垂直重心：落地踩實時下沉吸震（負值），蹬起最高點微升（正值），徹底消除飄浮感
    const plantDrop = Math.max(leadPlantWave, clampNum(trailPlantWave, 0.0, 1.0) * 0.65);
    const pushRise = Math.max(leadLift * 0.75, trailLift * 0.55);
    const pelvisBobY = (IK_CONFIG.crabPelvisLiftAmp * pushRise - IK_CONFIG.crabPelvisPlantDropAmp * plantDrop) * amp;

    // 骨盆側傾：配合蹬地與重心壓實，帶出力量感
    const pelvisRollZ = -rightDir * IK_CONFIG.crabPelvisRollAmp * (leadLift * 0.85 - trailLift * 0.70 - leadPlantWave * 0.45) * amp;

    return {
      spreadDeltaRollZ: spreadDeltaRollZ,
      thighRotX: baseThigh + thighDeltaX,
      shinRotX: baseKnee + shinDeltaX,
      hipTwistDeltaY: hipTwistDeltaY,
      pelvisSwayX: pelvisSwayX,
      pelvisBobY: pelvisBobY,
      pelvisRollZ: pelvisRollZ
    };
  }

  function ensureSegmentedLegRig(soldier, sidePrefix) {
    if (!soldier) {
      return { thigh: null, shin: null };
    }
    if (sidePrefix === 'Left') {
      return {
        thigh: soldier.leftThighGroup || soldier.leftLegPivot || null,
        shin: soldier.leftShinGroup || soldier.leftKneePivot || null
      };
    }
    return {
      thigh: soldier.rightThighGroup || soldier.rightLegPivot || null,
      shin: soldier.rightShinGroup || soldier.rightKneePivot || null
    };
  }

  function resolveUpperBodyPivot(soldier) {
    if (!soldier) return null;
    return soldier.upperBodyPivot
      || soldier.torsoPivot
      || soldier.chestPivot
      || soldier.spinePivot
      || soldier.upperBodyGroup
      || soldier.torsoGroup
      || soldier.chestGroup
      || null;
  }

  function sampleGaitCycle(phase) {
    const twoPi = Math.PI * 2.0;
    const u = (((phase / twoPi) % 1.0) + 1.0) % 1.0;

    const isStance = u < 0.5;
    const stanceT = isStance ? u * 2.0 : 1.0;
    const swingT = !isStance ? (u - 0.5) * 2.0 : 0.0;

    const heelStrike = 1.0 - smoothstep01(0.0, 0.05, stanceT);
    const footRoll = smoothstep01(0.0, 0.18, stanceT) * (1.0 - smoothstep01(0.78, 0.95, stanceT));
    const toePush = smoothstep01(0.0, 0.95, stanceT);

    const tightenedSwing = smoothstep01(0.0, 0.96, swingT);
    const swingArc = Math.pow(Math.sin(tightenedSwing * Math.PI), 0.78);
    const rearProbe = smoothstep01(0.0, 0.95, swingT);

    return {
      isStance: isStance,
      stanceT: stanceT,
      swingT: swingT,
      heelStrike: heelStrike,
      footRoll: footRoll,
      toePush: toePush,
      swingArc: swingArc,
      rearProbe: rearProbe
    };
  }

  class EnemyUpperLowerIKSystem {
    constructor() {
      this.initialized = false;
      this.soldierManager = null;
      this._states = new Map();
      this._unsubs = [];
    }

    initialize(options) {
      const opts = options || {};
      this.soldierManager = opts.soldierManager || TacticalWarfare.EnemySoldierMesh || null;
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
        this._unsubs.push(
          EventBus.on(Events.ENEMY_HIT, (payload) => {
            const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
            if (!id) return;
            const dmg = payload && typeof payload.damage === 'number' ? payload.damage : 25.0;
            const amt = clampNum(dmg / 50.0, 0.2, 1.25);
            const side = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
              ? clampNum(payload.hitDir.x, -1.0, 1.0)
              : 0.0;
            this.triggerHitFlinch(id, amt, side);
          })
        );
      }

      if (Events.ENEMY_KILL) {
        this._unsubs.push(
          EventBus.on(Events.ENEMY_KILL, (payload) => {
            const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
            if (id) this._states.delete(id);
          })
        );
      }

      if (Events.GAME_RESET) {
        this._unsubs.push(
          EventBus.on(Events.GAME_RESET, () => {
            this._states.clear();
          })
        );
      }
    }

    _getState(id) {
      let st = this._states.get(id);
      if (!st) {
        st = {
          phase: Math.random() * Math.PI * 2.0,
          idleBreathPhase: Math.random() * Math.PI * 2.0,
          moveBlend: 0.0,
          crouchBlend: 0.0,
          slideBlend: 0.0,
          forwardBlend: 0.0,
          backwardBlend: 0.0,
          crabBlend: 0.0,
          appliedPelvisYaw: 0.0,
          appliedPelvisRoll: 0.0,
          fireKick: 0.0,
          flinchPitch: 0.0,
          flinchYaw: 0.0,
          flinchRoll: 0.0
        };
        this._states.set(id, st);
      }
      return st;
    }

    triggerEnemyFireKick(soldierId, intensity) {
      if (!soldierId) return;
      const st = this._getState(soldierId);
      const mag = clampNum(typeof intensity === 'number' ? intensity : 1.0, 0.3, 1.6);
      st.fireKick = clampNum(st.fireKick + IK_CONFIG.fireKickImpulse * mag, 0.0, 0.22);
    }

    triggerHitFlinch(soldierId, intensity, dirSign) {
      if (!soldierId) return;
      const st = this._getState(soldierId);
      const mag = clampNum(typeof intensity === 'number' ? intensity : 0.65, 0.15, 1.25);
      const side = typeof dirSign === 'number' ? clampNum(dirSign, -1.0, 1.0) : 0.0;

      st.flinchPitch = clampNum(st.flinchPitch + IK_CONFIG.flinchPitchCap * mag, -IK_CONFIG.flinchPitchCap, IK_CONFIG.flinchPitchCap);
      st.flinchYaw = clampNum(st.flinchYaw + side * IK_CONFIG.flinchYawCap * mag, -IK_CONFIG.flinchYawCap, IK_CONFIG.flinchYawCap);
      st.flinchRoll = clampNum(st.flinchRoll - side * IK_CONFIG.flinchRollCap * mag, -IK_CONFIG.flinchRollCap, IK_CONFIG.flinchRollCap);
    }

    // 相容 37_main_bootstrap_3.js 的呼叫介面
    triggerEnemyHitFlinch(soldierId, dirSign) {
      this.triggerHitFlinch(soldierId, 0.72, typeof dirSign === 'number' ? dirSign : 0.0);
    }

    _classifyLocomotion(soldier, ctx) {
      const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;
      const vx = vel && typeof vel.x === 'number' ? vel.x : 0.0;
      const vz = vel && typeof vel.z === 'number' ? vel.z : 0.0;
      const horizSpeed = Math.hypot(vx, vz);

      const explicitSpeed = typeof ctx.moveSpeed === 'number' && !Number.isNaN(ctx.moveSpeed)
        ? Math.max(0.0, ctx.moveSpeed)
        : (typeof soldier.moveSpeed === 'number' && !Number.isNaN(soldier.moveSpeed) ? Math.max(0.0, soldier.moveSpeed) : 0.0);
      const speed = horizSpeed > 0.05 ? horizSpeed : explicitSpeed;

      const isCrouching = Boolean(ctx.isCrouching || soldier.isCrouching);
      const isSliding = Boolean(ctx.isSliding || soldier.isSliding);

      const rootYaw = soldier.rootGroup
        && soldier.rootGroup.rotation
        && typeof soldier.rootGroup.rotation.y === 'number'
        ? soldier.rootGroup.rotation.y
        : (typeof soldier.yaw === 'number' ? soldier.yaw : 0.0);

      let forwardSpeed = 0.0;
      let rightSpeed = 0.0;

      if (typeof ctx.forwardSpeed === 'number' && typeof ctx.rightSpeed === 'number'
        && (Math.abs(ctx.forwardSpeed) > 0.02 || Math.abs(ctx.rightSpeed) > 0.02)) {
        forwardSpeed = ctx.forwardSpeed;
        rightSpeed = ctx.rightSpeed;
      } else if (horizSpeed > 0.05) {
        const fwdX = -Math.sin(rootYaw);
        const fwdZ = -Math.cos(rootYaw);
        const rightX = Math.cos(rootYaw);
        const rightZ = -Math.sin(rootYaw);
        forwardSpeed = vx * fwdX + vz * fwdZ;
        rightSpeed = vx * rightX + vz * rightZ;
      } else if (typeof soldier.rightSpeed === 'number' && Math.abs(soldier.rightSpeed) > 0.05) {
        rightSpeed = soldier.rightSpeed;
      } else if (speed > 0.08) {
        forwardSpeed = speed;
      }

      const isMoving = speed > 0.08 || isSliding;
      const absRight = Math.abs(rightSpeed);
      const absForward = Math.abs(forwardSpeed);

      const explicitStrafe = Boolean(ctx.isStrafing || soldier.isStrafing || ctx.isCrab) && absRight >= 0.16;
      const hasEnoughLateral = absRight >= IK_CONFIG.crabMinLateralSpeed;
      const lateralRatioOk = absForward < 1e-4
        ? hasEnoughLateral
        : absRight >= absForward * IK_CONFIG.crabLateralToForwardRatio;

      const isCrab = isMoving && (explicitStrafe || (hasEnoughLateral && lateralRatioOk));

      // 連續橫移權重：純橫移 = 1.0，斜向 45° 拉槍 = 0.65~0.85，前進 = 0.0
      let crabWeight = 0.0;
      if (isMoving) {
        if (explicitStrafe) {
          crabWeight = clampNum(absRight / Math.max(absRight + absForward * 0.45, 0.25), 0.65, 1.0);
        } else if (hasEnoughLateral && lateralRatioOk) {
          const ratio = absRight / Math.max(absRight + absForward, 0.001);
          crabWeight = smoothstep01(0.30, 0.72, ratio);
        }
      }

      const isForward = isMoving && !isCrab;
      const isBackward = false;

      return {
        vx: vx,
        vz: vz,
        speed: speed,
        forwardSpeed: forwardSpeed,
        rightSpeed: rightSpeed,
        isMoving: isMoving,
        isForward: isForward,
        isBackward: isBackward,
        isCrab: isCrab,
        crabWeight: crabWeight,
        isCrouching: isCrouching,
        isSliding: isSliding
      };
    }

    _stepInertia(st, dt) {
      const safeDt = Math.max(0.006, dt);
      const flinchExp = Math.exp(-IK_CONFIG.flinchDecay * safeDt);
      const kickExp = Math.exp(-IK_CONFIG.fireKickDecay * safeDt);
      st.flinchPitch *= flinchExp;
      st.flinchYaw *= flinchExp;
      st.flinchRoll *= flinchExp;
      st.fireKick *= kickExp;
    }

    _stepPelvisAndLegs(THREE, soldier, st, dt, loc) {
      const blendAlpha = expAlpha(16.0, dt);
      const fastAlpha = expAlpha(22.0, dt);

      st.moveBlend = lerpNum(st.moveBlend, loc.isMoving ? 1.0 : 0.0, blendAlpha);
      st.crouchBlend = lerpNum(st.crouchBlend, loc.isCrouching ? 1.0 : 0.0, blendAlpha);
      st.slideBlend = lerpNum(st.slideBlend, loc.isSliding ? 1.0 : 0.0, fastAlpha);
      st.forwardBlend = lerpNum(st.forwardBlend, loc.isForward ? 1.0 : 0.0, blendAlpha);
      st.backwardBlend = lerpNum(st.backwardBlend, loc.isBackward ? 1.0 : 0.0, blendAlpha);
      st.crabBlend = lerpNum(st.crabBlend, loc.crabWeight, blendAlpha);

      st.idleBreathPhase += dt * 1.4;
      const idleWave = Math.sin(st.idleBreathPhase) * (1.0 - 0.7 * st.moveBlend);

      st.phase += computeCompactStepDelta(st, dt, loc);

      const leftGait = sampleGaitCycle(st.phase);
      const rightGait = sampleGaitCycle(st.phase + Math.PI);

      const lowStanceDrop = IK_CONFIG.baseLowPelvisY * (1.0 - 0.35 * st.crouchBlend);
      const crouchDrop = IK_CONFIG.crouchPelvisY * st.crouchBlend;
      const slideDrop = IK_CONFIG.slidePelvisY * st.slideBlend;

      const bobScale = (1.0 - 0.45 * st.crouchBlend) * (0.25 + 0.75 * st.moveBlend);
      const runBounce = Math.abs(Math.sin(st.phase));
      let pelvisBobY = runBounce * IK_CONFIG.pelvisBobAmp * bobScale;
      let pelvisSwayX = -Math.sin(st.phase) * IK_CONFIG.pelvisSwayXAmp * st.moveBlend;
      const pelvisPushZ = -runBounce * IK_CONFIG.pelvisPushZAmp * st.moveBlend * (1.0 - 0.75 * st.crabBlend);
      let pelvisYaw = -Math.sin(st.phase) * IK_CONFIG.pelvisYawAmp * st.moveBlend * (1.0 - 0.85 * st.crabBlend);
      let pelvisRoll = Math.cos(st.phase) * IK_CONFIG.pelvisRollAmp * st.moveBlend;

      const legAlpha = expAlpha(28.0, dt);

      const baseThigh = IK_CONFIG.thighBaseRad
        + IK_CONFIG.thighMoveBiasRad * st.moveBlend
        + IK_CONFIG.crouchHipDelta * st.crouchBlend;

      const baseKnee = IK_CONFIG.kneeAngleRad + IK_CONFIG.crouchKneeDelta * st.crouchBlend;

      const lateralSpeedScale = clampNum(Math.abs(loc.rightSpeed) / 2.4, 0.62, 1.25);
      const crabLeft = computeCrabShuffleMotion(st.phase, loc.rightSpeed, loc.forwardSpeed, lateralSpeedScale, baseThigh, baseKnee, -1.0);
      const crabRight = computeCrabShuffleMotion(st.phase, loc.rightSpeed, loc.forwardSpeed, lateralSpeedScale, baseThigh, baseKnee, 1.0);

      if (st.crabBlend > 0.01) {
        const crabSway = (crabLeft.pelvisSwayX + crabRight.pelvisSwayX) * 0.5;
        const crabBob = (crabLeft.pelvisBobY + crabRight.pelvisBobY) * 0.5;
        const crabRoll = (crabLeft.pelvisRollZ + crabRight.pelvisRollZ) * 0.5;
        pelvisSwayX = lerpNum(pelvisSwayX, crabSway, st.crabBlend);
        pelvisBobY = lerpNum(pelvisBobY, crabBob, st.crabBlend);
        pelvisRoll = lerpNum(pelvisRoll, crabRoll, st.crabBlend);
      }

      const applySegmentedLeg = (legPivot, sidePrefix, gait, sideSign, crabMotion) => {
        if (!legPivot) return;
        const seg = ensureSegmentedLegRig(soldier, sidePrefix);

        const stanceDrive = gait.isStance ? (gait.toePush * 0.92 + gait.footRoll * 0.08) : 0.0;
        const swingLift = !gait.isStance ? gait.swingArc : 0.0;

        let thighRotX = baseThigh
          - stanceDrive * IK_CONFIG.thighPushBackRad * st.moveBlend
          + swingLift * IK_CONFIG.thighSwingAmpRad * st.moveBlend;

        let shinRotX = baseKnee
          + stanceDrive * IK_CONFIG.kneePushExtendRad * 0.85 * st.moveBlend
          + swingLift * IK_CONFIG.kneeSwingAddRad * st.moveBlend;

        const baseSpread = sideSign * (IK_CONFIG.legSpreadHalfAngleRad + IK_CONFIG.crabBaseSpreadAddRad * st.crabBlend);
        let spreadRollZ = baseSpread;
        let outwardTwistY = -sideSign * IK_CONFIG.legTwistOutRad;

        if (st.crabBlend > 0.01 && crabMotion) {
          let targetCrabRollZ = baseSpread + crabMotion.spreadDeltaRollZ;
          // 防雙腿交叉穿模硬鎖：右腿保持 >= +clearance，左腿保持 <= -clearance
          const minClear = IK_CONFIG.crabMinMidlineClearanceRad;
          if (sideSign > 0.0) {
            targetCrabRollZ = Math.max(minClear, targetCrabRollZ);
          } else {
            targetCrabRollZ = Math.min(-minClear, targetCrabRollZ);
          }

          spreadRollZ = lerpNum(spreadRollZ, targetCrabRollZ, st.crabBlend);
          thighRotX = lerpNum(thighRotX, crabMotion.thighRotX, st.crabBlend);
          shinRotX = lerpNum(shinRotX, crabMotion.shinRotX, st.crabBlend);
          outwardTwistY = lerpNum(outwardTwistY, outwardTwistY + crabMotion.hipTwistDeltaY, st.crabBlend);
        }

        legPivot.rotation.x = lerpNum(legPivot.rotation.x, 0.0, legAlpha);
        legPivot.rotation.z = lerpNum(legPivot.rotation.z, clampNum(spreadRollZ, -0.82, 0.82), legAlpha);

        if (seg.thigh) {
          seg.thigh.rotation.x = lerpNum(seg.thigh.rotation.x, clampNum(thighRotX, -0.50, 1.80), legAlpha);
          seg.thigh.rotation.y = lerpNum(seg.thigh.rotation.y, clampNum(outwardTwistY, -0.55, 0.55), legAlpha);
        }
        if (seg.shin) {
          seg.shin.rotation.x = lerpNum(seg.shin.rotation.x, clampNum(shinRotX, -2.15, 0.12), legAlpha);
          seg.shin.rotation.y = lerpNum(seg.shin.rotation.y, outwardTwistY * 0.30, legAlpha);
        }
      };

      applySegmentedLeg(soldier.leftLegPivot, 'Left', leftGait, -1.0, crabLeft);
      applySegmentedLeg(soldier.rightLegPivot, 'Right', rightGait, 1.0, crabRight);

      // 根據是否存在獨立上身骨骼，決定骨盆順向偏轉上限（避免無上身節點時把槍口帶偏）
      const hasUpperPivot = Boolean(resolveUpperBodyPivot(soldier));
      const maxPelvisYaw = hasUpperPivot ? IK_CONFIG.crabPelvisYawMaxRad : 0.13;
      const crabPelvisYaw = st.crabBlend > 0.01
        ? clampNum(-loc.rightSpeed * 0.10, -maxPelvisYaw, maxPelvisYaw) * st.crabBlend
        : 0.0;

      const finalPelvisYaw = pelvisYaw + crabPelvisYaw;
      const finalPelvisRoll = pelvisRoll + st.flinchRoll * 0.25;

      st.appliedPelvisYaw = finalPelvisYaw;
      st.appliedPelvisRoll = finalPelvisRoll;

      if (soldier.bodyPivot) {
        const targetBodyY = clampNum(lowStanceDrop + crouchDrop + slideDrop + pelvisBobY, -0.34, 0.05);
        const targetLeanX = IK_CONFIG.torsoForwardLeanBaseRad
          + IK_CONFIG.torsoForwardLeanMoveRad * st.moveBlend
          + IK_CONFIG.crabPelvisLeanExtraRad * st.crabBlend
          + st.flinchPitch * 0.25
          + (hasUpperPivot ? 0.0 : st.fireKick * 0.35);

        soldier.bodyPivot.position.x = lerpNum(soldier.bodyPivot.position.x, pelvisSwayX + idleWave * 0.002, fastAlpha);
        soldier.bodyPivot.position.y = lerpNum(soldier.bodyPivot.position.y, targetBodyY, fastAlpha);
        soldier.bodyPivot.position.z = lerpNum(soldier.bodyPivot.position.z, pelvisPushZ, fastAlpha);

        soldier.bodyPivot.rotation.x = lerpNum(soldier.bodyPivot.rotation.x, clampNum(targetLeanX, -0.48, 0.22), blendAlpha);
        soldier.bodyPivot.rotation.y = lerpNum(soldier.bodyPivot.rotation.y, finalPelvisYaw, blendAlpha);
        soldier.bodyPivot.rotation.z = lerpNum(soldier.bodyPivot.rotation.z, finalPelvisRoll, blendAlpha);
      }
    }

    /**
     * 上下半身解耦（Upper-Lower Dissociation）：
     * 當骨盆隨橫移步態順向偏轉與側傾時，上身反向鎖死瞄準線，並疊加開火後座與受擊硬直。
     */
    _stepUpperBody(soldier, st, dt, ctx) {
      const upperPivot = resolveUpperBodyPivot(soldier);
      if (!upperPivot) return;

      const upperAlpha = expAlpha(22.0, dt);
      const hasTarget = ctx && ctx.hasTarget !== false;
      const counterScale = hasTarget ? IK_CONFIG.crabUpperCounterYawRatio : 0.45;

      const counterYaw = -st.appliedPelvisYaw * counterScale + st.flinchYaw * 0.55;
      const counterRoll = -st.appliedPelvisRoll * 0.65 + st.flinchRoll * 0.45;
      const recoilPitch = st.fireKick + st.flinchPitch * 0.65;

      upperPivot.rotation.x = lerpNum(upperPivot.rotation.x, clampNum(recoilPitch, -0.25, 0.30), upperAlpha);
      upperPivot.rotation.y = lerpNum(upperPivot.rotation.y, clampNum(counterYaw, -0.42, 0.42), upperAlpha);
      upperPivot.rotation.z = lerpNum(upperPivot.rotation.z, clampNum(counterRoll, -0.25, 0.25), upperAlpha);
    }

    updateSoldier(soldier, deltaTime, ikContext) {
      const THREE = global.THREE;
      if (!THREE || !soldier || !soldier.alive || !soldier.rootGroup) return;

      const dt = clampNum(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
      const ctx = ikContext || {};
      const st = this._getState(soldier.id);

      const loc = this._classifyLocomotion(soldier, ctx);
      this._stepInertia(st, dt);
      this._stepPelvisAndLegs(THREE, soldier, st, dt, loc);
      this._stepUpperBody(soldier, st, dt, ctx);
    }

    updateBatch(deltaTime, contexts) {
      if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') return;
      const soldiers = this.soldierManager.getAllSoldiers();
      if (!Array.isArray(soldiers)) return;

      const isMap = contexts && typeof contexts.get === 'function';
      const isArr = Array.isArray(contexts);

      for (let i = 0; i < soldiers.length; i = i + 1) {
        const s = soldiers[i];
        if (!s || !s.alive) continue;

        let ctx = null;
        if (isMap) ctx = contexts.get(s.id) || null;
        else if (isArr) ctx = contexts.find((x) => x && (x.id === s.id || x.soldierId === s.id)) || null;

        this.updateSoldier(s, deltaTime, ctx);
      }
    }

    dispose() {
      for (let i = 0; i < this._unsubs.length; i++) {
        if (typeof this._unsubs[i] === 'function') this._unsubs[i]();
      }
      this._unsubs = [];
      this._states.clear();
      this.initialized = false;
    }
  }

  const ikInstance = new EnemyUpperLowerIKSystem();
  const moduleExport = {
    EnemyUpperLowerIKClass: EnemyUpperLowerIKSystem,
    instance: ikInstance,
    UPPER_LOWER_IK_CONFIG: IK_CONFIG
  };

  TacticalWarfare.EnemyUpperLowerIK = ikInstance;
  TacticalWarfare.registerModule('27_enemy_upper_lower_ik', moduleExport);
})(window);
