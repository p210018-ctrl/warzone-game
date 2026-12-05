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

    // =========================================================================
    // Gather-First 戰術螃蟹步（後腳先併攏 -> 重心交接 -> 前腳再外挪）參數
    // =========================================================================
    crabMinLateralSpeed: 0.22,
    crabLateralToForwardRatio: 0.42,
    crabForwardSwingScale: 0.34,

    // 距離驅動步距（米/完整週期）：讓「併步 -> 外跨」節奏緊湊且咬死地面不滑冰
    crabStrideMetersMin: 0.56,
    crabStrideMetersMax: 0.96,
    crabMinPhaseRate: 1.85,
    crabMaxPhaseRate: 17.5,

    // 防穿模硬鎖與寬/窄站距角度
    // 領先腳支撐期 64% 掃過 0.40 rad；跟隨腳支撐期 56% 掃過 0.35 rad -> 兩腳對地線性角速度完全相等（0.625 rad/cycle）
    crabMinMidlineClearanceRad: 4.2 * DEG2RAD,
    crabLeadInnerRollRad: 0.09,                // 領先腳併步完成時靠內位置（貼近中線但不交叉）
    crabLeadOuterRollRad: 0.49,                // 領先腳外挪落地位置（寬站距）
    crabTrailInnerRollRad: -0.075,             // 跟隨腳內收拍腳落點（緊貼領先腳旁但不穿模）
    crabTrailOuterRollRad: -0.425,             // 跟隨腳支撐蹬推終點（寬站距後端）

    // Phase 1 & 2：跟隨腳（後腳）提膝內收併攏、踩實交接、支撐蹬推
    crabTrailGatherThighRad: 0.34,             // 後腳併步時提膝高度（離地不拖腳）
    crabTrailGatherKneeRad: -0.52,             // 後腳併步時乾脆折膝內收
    crabTrailPlantThighRad: 0.12,              // 後腳併攏踩實瞬間屈髖承重
    crabTrailPlantKneeRad: -0.18,              // 後腳併攏踩實瞬間屈膝吸震（重心交接頓點）
    crabTrailPushThighRad: -0.20,              // 前腳外挪期間，後腳釘地微後伸支撐推進
    crabTrailPushKneeRad: 0.32,                // 後腳支撐推進時的膝蓋微蹬展

    // Phase 3：領先腳（前腳）外側挪出、落地吸震、低姿支撐
    crabLeadStepOutThighRad: 0.36,             // 前腳外挪時抬腿高度
    crabLeadStepOutKneeRad: -0.50,             // 前腳外挪時折膝俐落外跨
    crabLeadPlantThighRad: 0.13,               // 前腳外跨踩實瞬間屈髖吸震
    crabLeadPlantKneeRad: -0.20,               // 前腳外跨踩實瞬間屈膝吃重
    crabLeadStanceDriveKneeRad: 0.08,          // 前腳支撐等後腳併攏時的穩定撐力

    // 輕微錯步、低重心控制與上身水平鎖穩
    crabSagittalStaggerRad: 0.14,              // 保持微幅前後錯步，消除紙片平面感
    crabHipTurnYRad: 0.18,                     // 膝蓋與小腿略順移動方向外旋
    crabPelvisYawMaxRad: 0.16,                 // 收斂下盤扭轉上限，維持穩重拉槍姿態
    crabPelvisStepYawAmp: 0.042,               // 併步與外挪時的微幅發力扭轉
    crabUpperCounterYawRatio: 0.96,            // 上半身幾乎死鎖瞄準線，不左右甩槍

    // 重心下壓與平穩橫移（不大幅上下彈跳、不左右搖頭晃腦）
    crabBaseStanceDropY: -0.056,               // 戰術低重心基礎壓低（Combat Squat）
    crabGeoSpanDropAmp: 0.036,                 // 兩腳張開時的幾何下沉補償
    crabPelvisPlantDropAmp: 0.022,             // 踩地瞬間短促重量感頓點
    crabTransferDipAmp: 0.018,                 // Phase 2 併步重心交接時的紮實微沉
    crabPelvisSwayAmp: 0.056,                  // 重心明確在兩支撐腳間切換，但不甩動上身
    crabPelvisRollAmp: 0.034,                  // 克制的骨盆側傾，保持肩線水平
    crabAccelBankAmp: 0.032,                   // 啟停與急停變向時的輕微慣性側壓
    crabPelvisLeanExtraRad: -4.5 * DEG2RAD,    // 橫移時略微前傾壓槍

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
    } else if (loc.isCrouching) {
      cadence *= IK_CONFIG.crouchCadenceMult;
    }

    const briskEntryFactor = 0.96 + 0.04 * st.moveBlend;
    return cadence * dt * briskEntryFactor;
  }

  /**
   * 距離驅動橫移相位推進器（防滑冰核心）：
   * 嚴格以本幀實際橫移位移 / 動態物理步距計算角速度，讓併步與外挪和地面位移同步。
   */
  function computeGroundedCrabPhaseDelta(st, dt, loc) {
    if (!st || !loc || !loc.isMoving) {
      return 0.0;
    }

    const absLat = Math.abs(loc.rightSpeed);
    const absFwd = Math.abs(loc.forwardSpeed);
    const effectiveSpeed = Math.hypot(absLat, absFwd * 0.35);
    if (effectiveSpeed < 0.06) {
      return 0.0;
    }

    // 速度越快步距自然放大，慢移縮成緊湊小碎步；蹲姿步距收斂
    const speedT = clampNum((effectiveSpeed - 0.45) / 2.65, 0.0, 1.0);
    const strideMeters = lerpNum(IK_CONFIG.crabStrideMetersMin, IK_CONFIG.crabStrideMetersMax, speedT)
      * (1.0 - 0.16 * st.crouchBlend);

    const rawRate = (effectiveSpeed / Math.max(0.42, strideMeters)) * Math.PI * 2.0;
    const clampedRate = clampNum(rawRate, IK_CONFIG.crabMinPhaseRate, IK_CONFIG.crabMaxPhaseRate);
    return clampedRate * dt;
  }

  /**
   * Gather-First 戰術螃蟹步（後腳先併攏 -> 重心交接 -> 前腳再外挪）：
   * 以完全連續的分段鎖地運動學實作（跨 u=0/1、0.44、0.56、0.92 零跳變）：
   *
   * 週期 u in [0.00, 1.00)（以向右移 dir = +1 為例，左移 dir = -1 完整鏡像）：
   * 1. Phase 1 — 跟隨腳內收併攏 [0.00, 0.44)：
   *    - 領先腳（右腳）：鎖地支撐，從外跨點線性平順承重，穩住重心。
   *    - 跟隨腳（左腳）：屈膝提腿離地，果斷向內收攏拍近領先腳（縮窄站距、不交叉）。
   * 2. Phase 2 — 併步踩實與重心交接 [0.44, 0.56)：
   *    - 跟隨腳（左腳）在領先腳旁踩實吸震，雙腳短暫緊鄰共撐。
   *    - 骨盆重心從領先腳順暢移交至跟隨腳，讓領先腳卸重準備外跨。
   * 3. Phase 3 — 領先腳外側挪出 [0.56, 0.92) & 落地吃重 [0.92, 1.00)：
   *    - 跟隨腳（左腳）：鎖地支撐並於後段穩健蹬推，把身體水平送往目標方向。
   *    - 領先腳（右腳）：卸重抬腿向外側跨出並於 0.92 踩實吸震，重新張開寬站姿。
   */
  function computeGatherFirstCrabCycle(
    crabPhase,
    rightDir,
    forwardSpeed,
    speedScale,
    crouchBlend,
    lateralAccel,
    baseThigh,
    baseKnee
  ) {
    const twoPi = Math.PI * 2.0;
    const u = (((crabPhase / twoPi) % 1.0) + 1.0) % 1.0;
    const dir = rightDir >= 0.0 ? 1.0 : -1.0;

    // 速度越大步幅越開；蹲姿收斂外展幅度以維持低姿穩定感
    const amp = clampNum(speedScale, 0.56, 1.24) * (1.0 - 0.16 * crouchBlend);
    const fwdBias = clampNum(forwardSpeed * 0.11, -0.22, 0.22) * IK_CONFIG.crabForwardSwingScale;

    const GATHER_END = 0.44;
    const TRANSFER_END = 0.56;
    const STEPOUT_END = 0.92;

    // -------------------------------------------------------------------------
    // 1. 跟隨腳（Trailing Leg，位於 -dir 側）：先內收併攏 -> 踩實承重 -> 釘地蹬推
    // -------------------------------------------------------------------------
    const trailInner = IK_CONFIG.crabTrailInnerRollRad;
    const trailOuter = trailInner + (IK_CONFIG.crabTrailOuterRollRad - trailInner) * amp;

    let trailDirRoll = trailInner;
    let trailLift = 0.0;
    let trailPlantImpact = 0.0;
    let trailPushActive = 0.0;
    let trailThighDelta = 0.0;
    let trailShinDelta = 0.0;
    let trailHipTwistExtra = 0.0;

    if (u < GATHER_END) {
      // Phase 1：後腳屈膝提腿，俐落內收併向領先腳
      const swT = u / GATHER_END;
      const gatherT = smoothstep01(0.0, 0.96, swT);
      trailDirRoll = lerpNum(trailOuter, trailInner, gatherT);

      trailLift = Math.pow(Math.sin(swT * Math.PI), 0.72);
      // 銜接上一拍末段蹬伸的平滑收腳釋放，確保跨 u=0/1 完全連續
      const pushRelease = 1.0 - smoothstep01(0.0, 0.18, swT);
      trailPushActive = pushRelease;

      const staggerGather = lerpNum(0.95, 0.30, gatherT);

      trailThighDelta = IK_CONFIG.crabTrailGatherThighRad * trailLift * amp
        + IK_CONFIG.crabTrailPushThighRad * pushRelease * amp
        - IK_CONFIG.crabSagittalStaggerRad * staggerGather * amp
        - fwdBias * lerpNum(0.85, 0.25, gatherT);

      trailShinDelta = IK_CONFIG.crabTrailGatherKneeRad * trailLift * amp
        + IK_CONFIG.crabTrailPushKneeRad * pushRelease * amp;

      trailHipTwistExtra = dir * lerpNum(0.06, 0.0, gatherT) * amp;
    } else {
      // Phase 2 & 3：後腳於中線旁踩實吃重，並全程嚴格線性鎖地支撐直到前腳外跨完成
      const stT = (u - GATHER_END) / (1.0 - GATHER_END);
      trailDirRoll = lerpNum(trailInner, trailOuter, stT);

      // Phase 2 併步落地吸震（前 25% 支撐期，對應 u in [0.44, 0.58)）
      if (stT < 0.25) {
        trailPlantImpact = Math.sin((stT / 0.25) * Math.PI);
      }

      // Phase 3 前腳外挪時，後腳穩健蹬地送出重心
      trailPushActive = smoothstep01(0.22, 0.92, stT);
      const staggerStance = lerpNum(0.30, 0.95, stT);

      trailThighDelta = IK_CONFIG.crabTrailPlantThighRad * trailPlantImpact * amp
        + IK_CONFIG.crabTrailPushThighRad * trailPushActive * amp
        - IK_CONFIG.crabSagittalStaggerRad * staggerStance * amp
        - fwdBias * lerpNum(0.25, 0.85, stT);

      trailShinDelta = IK_CONFIG.crabTrailPlantKneeRad * trailPlantImpact * amp
        + IK_CONFIG.crabTrailPushKneeRad * trailPushActive * amp;

      trailHipTwistExtra = dir * 0.06 * trailPushActive * amp;
    }

    // -------------------------------------------------------------------------
    // 2. 領先腳（Leading Leg，位於 +dir 側）：鎖地等併步 -> 重心交接 -> 外側挪出
    // -------------------------------------------------------------------------
    const leadInner = IK_CONFIG.crabLeadInnerRollRad;
    const leadOuter = leadInner + (IK_CONFIG.crabLeadOuterRollRad - leadInner) * amp;

    let leadDirRoll = leadOuter;
    let leadLift = 0.0;
    let leadPlantImpact = 0.0;
    let leadThighDelta = 0.0;
    let leadShinDelta = 0.0;
    let leadHipTwistExtra = 0.0;

    if (u >= TRANSFER_END && u < STEPOUT_END) {
      // Phase 3：後腳已踩實接管體重，前腳抬腿果斷向外側挪出
      const swT = (u - TRANSFER_END) / (STEPOUT_END - TRANSFER_END);
      const reachT = 1.0 - Math.pow(1.0 - swT, 2.05);
      leadDirRoll = lerpNum(leadInner, leadOuter, reachT);

      leadLift = Math.pow(Math.sin(swT * Math.PI), 0.74);
      // 末段微伸小腿找點踩實，並於 swT=1.0 歸零保持完全連續
      const reachSnap = smoothstep01(0.48, 0.84, swT) * (1.0 - smoothstep01(0.84, 1.0, swT));
      const staggerSwing = lerpNum(0.35, 0.95, reachT);

      leadThighDelta = IK_CONFIG.crabLeadStepOutThighRad * leadLift * amp
        + IK_CONFIG.crabSagittalStaggerRad * staggerSwing * amp
        + fwdBias * lerpNum(-0.25, 0.85, reachT);

      leadShinDelta = IK_CONFIG.crabLeadStepOutKneeRad * leadLift * amp
        + 0.09 * reachSnap * amp;

      leadHipTwistExtra = -dir * 0.09 * reachT * amp;
    } else {
      // Phase 3 末段落地 [0.92, 1.00) + Phase 1 & 2 支撐期 [0.00, 0.56)：總長 0.64 嚴格線性鎖地
      const leadStanceDur = (1.0 - STEPOUT_END) + TRANSFER_END;
      const leadStanceU = u >= STEPOUT_END ? (u - STEPOUT_END) : (u + (1.0 - STEPOUT_END));
      const stT = clampNum(leadStanceU / leadStanceDur, 0.0, 1.0);
      leadDirRoll = lerpNum(leadOuter, leadInner, stT);

      // 外跨踩實吸震（前 30% 支撐期，自然跨越 u=0/1 邊界）
      if (stT < 0.30) {
        leadPlantImpact = Math.sin((stT / 0.30) * Math.PI);
      }

      // 支撐中段穩定撐起體重，末段平滑卸力交給後腳
      const supportArc = Math.sin(smoothstep01(0.22, 1.0, stT) * Math.PI);
      const staggerStance = lerpNum(0.95, 0.35, stT);

      leadThighDelta = IK_CONFIG.crabLeadPlantThighRad * leadPlantImpact * amp
        - 0.05 * supportArc * amp
        + IK_CONFIG.crabSagittalStaggerRad * staggerStance * amp
        + fwdBias * lerpNum(0.85, -0.25, stT);

      leadShinDelta = IK_CONFIG.crabLeadPlantKneeRad * leadPlantImpact * amp
        + IK_CONFIG.crabLeadStanceDriveKneeRad * supportArc * amp;

      leadHipTwistExtra = -dir * lerpNum(0.09, 0.0, stT) * amp;
    }

    // -------------------------------------------------------------------------
    // 3. 轉換為左右腿骨骼目標值 + 嚴格中線防穿模鎖
    // -------------------------------------------------------------------------
    const baseHipTurnY = -dir * IK_CONFIG.crabHipTurnYRad * amp;
    const minClear = IK_CONFIG.crabMinMidlineClearanceRad;

    const leadMotion = {
      targetRollZ: dir * leadDirRoll,
      thighRotX: baseThigh + leadThighDelta,
      shinRotX: baseKnee + leadShinDelta,
      hipTwistDeltaY: baseHipTurnY + leadHipTwistExtra
    };

    const trailMotion = {
      targetRollZ: dir * trailDirRoll,
      thighRotX: baseThigh + trailThighDelta,
      shinRotX: baseKnee + trailShinDelta,
      hipTwistDeltaY: baseHipTurnY + trailHipTwistExtra
    };

    // 右移（dir > 0）：右腳=領先、左腳=跟隨；左移（dir < 0）：左腳=領先、右腳=跟隨
    const leftLeg = dir > 0.0 ? trailMotion : leadMotion;
    const rightLeg = dir > 0.0 ? leadMotion : trailMotion;

    // 防交叉穿模硬鎖：左腿 <= -minClear，右腿 >= +minClear
    leftLeg.targetRollZ = Math.min(-minClear, leftLeg.targetRollZ);
    rightLeg.targetRollZ = Math.max(minClear, rightLeg.targetRollZ);

    // -------------------------------------------------------------------------
    // 4. 骨盆重心轉移、低姿平穩控制與重量頓點（上身保持水平不晃動）
    // -------------------------------------------------------------------------
    const legSpan = Math.abs(leadDirRoll - trailDirRoll);
    const geoSpanDrop = -IK_CONFIG.crabGeoSpanDropAmp * smoothstep01(0.22, 0.90, legSpan);

    // 踩地吸震頓點 + Phase 2 併步重心交接微沉
    const impactDrop = -IK_CONFIG.crabPelvisPlantDropAmp * (leadPlantImpact * 0.85 + trailPlantImpact) * amp;
    const transferDip = -IK_CONFIG.crabTransferDipAmp * trailPlantImpact * amp;
    const pelvisBobY = IK_CONFIG.crabBaseStanceDropY + geoSpanDrop + impactDrop + transferDip;

    // 明確的重心歸屬曲線（完全週期連續）：
    // Phase 1 後腳併攏 -> 重心穩壓在領先腳 (+1.0)
    // Phase 2 併步交接 -> 重心從領先腳順暢移至跟隨腳 (+1.0 -> -0.75)
    // Phase 3 前腳外挪 -> 重心穩壓在跟隨腳 (-0.75)
    // 前腳外跨踩實 -> 重心平順回交給領先腳 (-0.75 -> +1.0)
    let weightOnLead = 1.0;
    if (u >= 0.04 && u < 0.42) {
      weightOnLead = 1.0;
    } else if (u >= 0.42 && u < 0.58) {
      weightOnLead = lerpNum(1.0, -0.75, smoothstep01(0.42, 0.58, u));
    } else if (u >= 0.58 && u < 0.88) {
      weightOnLead = -0.75;
    } else {
      const tWrap = u >= 0.88 ? (u - 0.88) / 0.16 : (u + 0.12) / 0.16;
      weightOnLead = lerpNum(-0.75, 1.0, smoothstep01(0.0, 1.0, tWrap));
    }
    const pelvisSwayX = dir * IK_CONFIG.crabPelvisSwayAmp * weightOnLead * amp;

    // 克制的骨盆側傾與扭轉：帶出下盤發力感，但不讓肩線與槍口左右甩動
    const accelBank = clampNum(-lateralAccel * 0.008, -IK_CONFIG.crabAccelBankAmp, IK_CONFIG.crabAccelBankAmp);
    const gaitRoll = -dir * IK_CONFIG.crabPelvisRollAmp
      * (trailPushActive * 0.55 - leadPlantImpact * 0.65 + trailPlantImpact * 0.45)
      * amp;
    const pelvisRollZ = gaitRoll + accelBank;

    const pelvisYawDelta = -dir * IK_CONFIG.crabPelvisStepYawAmp
      * (trailPushActive * 0.60 - trailLift * 0.35 - leadPlantImpact * 0.35)
      * amp;

    const pelvisPushZ = -0.012 * (trailPushActive * 0.6 + trailPlantImpact * 0.5 + leadPlantImpact * 0.4) * amp;

    return {
      left: leftLeg,
      right: rightLeg,
      pelvisSwayX: pelvisSwayX,
      pelvisBobY: pelvisBobY,
      pelvisRollZ: pelvisRollZ,
      pelvisYawDelta: pelvisYawDelta,
      pelvisPushZ: pelvisPushZ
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
          crabPhase: 0.02 * Math.PI * 2.0,
          crabDir: 1.0,
          wasCrabbing: false,
          prevRightSpeed: 0.0,
          smoothedLateralAccel: 0.0,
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

      const explicitStrafe = Boolean(ctx.isStrafing || soldier.isStrafing || ctx.isCrab) && absRight >= 0.14;
      const hasEnoughLateral = absRight >= IK_CONFIG.crabMinLateralSpeed;
      const lateralRatioOk = absForward < 1e-4
        ? hasEnoughLateral
        : absRight >= absForward * IK_CONFIG.crabLateralToForwardRatio;

      const isCrab = isMoving && (explicitStrafe || (hasEnoughLateral && lateralRatioOk));

      // 連續橫移權重：純橫移 = 1.0，斜向 45° 拉槍 = 0.65~0.88，前進 = 0.0
      let crabWeight = 0.0;
      if (isMoving) {
        if (explicitStrafe) {
          crabWeight = clampNum(absRight / Math.max(absRight + absForward * 0.42, 0.22), 0.68, 1.0);
        } else if (hasEnoughLateral && lateralRatioOk) {
          const ratio = absRight / Math.max(absRight + absForward, 0.001);
          crabWeight = smoothstep01(0.28, 0.70, ratio);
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
      const fastAlpha = expAlpha(24.0, dt);
      const crabBlendAlpha = expAlpha(20.0, dt);

      st.moveBlend = lerpNum(st.moveBlend, loc.isMoving ? 1.0 : 0.0, blendAlpha);
      st.crouchBlend = lerpNum(st.crouchBlend, loc.isCrouching ? 1.0 : 0.0, blendAlpha);
      st.slideBlend = lerpNum(st.slideBlend, loc.isSliding ? 1.0 : 0.0, fastAlpha);
      st.forwardBlend = lerpNum(st.forwardBlend, loc.isForward ? 1.0 : 0.0, blendAlpha);
      st.backwardBlend = lerpNum(st.backwardBlend, loc.isBackward ? 1.0 : 0.0, blendAlpha);
      st.crabBlend = lerpNum(st.crabBlend, loc.crabWeight, crabBlendAlpha);

      // 橫向加速度追蹤（驅動啟停與急停變向時的重心側壓）
      const rawLateralAccel = clampNum((loc.rightSpeed - st.prevRightSpeed) / Math.max(0.008, dt), -18.0, 18.0);
      st.smoothedLateralAccel = lerpNum(st.smoothedLateralAccel, rawLateralAccel, expAlpha(14.0, dt));
      st.prevRightSpeed = loc.rightSpeed;

      // 初次進入螃蟹步或方向反轉（AD 變向）：一律從 Phase 1「跟隨腳先併攏」乾淨起手
      if (Math.abs(loc.rightSpeed) > 0.14) {
        const newDir = loc.rightSpeed >= 0.0 ? 1.0 : -1.0;
        const enteringCrab = loc.isCrab && !st.wasCrabbing && st.crabBlend < 0.25;
        if (newDir !== st.crabDir || enteringCrab) {
          st.crabPhase = 0.02 * Math.PI * 2.0;
          st.crabDir = newDir;
        }
      }
      st.wasCrabbing = loc.isCrab;

      st.idleBreathPhase += dt * 1.4;
      const idleWave = Math.sin(st.idleBreathPhase) * (1.0 - 0.7 * st.moveBlend);

      // 前進/常規相位與橫移螃蟹步相位獨立推進
      st.phase += computeCompactStepDelta(st, dt, loc);
      if (st.crabBlend > 0.01 && loc.isMoving) {
        st.crabPhase += computeGroundedCrabPhaseDelta(st, dt, loc);
      }

      const leftGait = sampleGaitCycle(st.phase);
      const rightGait = sampleGaitCycle(st.phase + Math.PI);

      const lowStanceDrop = IK_CONFIG.baseLowPelvisY * (1.0 - 0.35 * st.crouchBlend);
      const crouchDrop = IK_CONFIG.crouchPelvisY * st.crouchBlend;
      const slideDrop = IK_CONFIG.slidePelvisY * st.slideBlend;

      const bobScale = (1.0 - 0.45 * st.crouchBlend) * (0.25 + 0.75 * st.moveBlend);
      const runBounce = Math.abs(Math.sin(st.phase));
      let pelvisBobY = runBounce * IK_CONFIG.pelvisBobAmp * bobScale;
      let pelvisSwayX = -Math.sin(st.phase) * IK_CONFIG.pelvisSwayXAmp * st.moveBlend;
      let pelvisPushZ = -runBounce * IK_CONFIG.pelvisPushZAmp * st.moveBlend * (1.0 - 0.75 * st.crabBlend);
      let pelvisYaw = -Math.sin(st.phase) * IK_CONFIG.pelvisYawAmp * st.moveBlend * (1.0 - 0.92 * st.crabBlend);
      let pelvisRoll = Math.cos(st.phase) * IK_CONFIG.pelvisRollAmp * st.moveBlend;

      // 橫移模式提高腿部響應速度，讓併步拍腳與外跨落點乾脆清晰
      const legAlpha = expAlpha(lerpNum(28.0, 42.0, st.crabBlend), dt);

      const baseThigh = IK_CONFIG.thighBaseRad
        + IK_CONFIG.thighMoveBiasRad * st.moveBlend
        + IK_CONFIG.crouchHipDelta * st.crouchBlend;

      const baseKnee = IK_CONFIG.kneeAngleRad + IK_CONFIG.crouchKneeDelta * st.crouchBlend;

      // 執行 Gather-First 戰術螃蟹步解算
      const lateralSpeedScale = clampNum(Math.abs(loc.rightSpeed) / 2.25, 0.58, 1.24);
      const crabCycle = st.crabBlend > 0.005
        ? computeGatherFirstCrabCycle(
            st.crabPhase,
            st.crabDir,
            loc.forwardSpeed,
            lateralSpeedScale,
            st.crouchBlend,
            st.smoothedLateralAccel,
            baseThigh,
            baseKnee
          )
        : null;

      if (crabCycle && st.crabBlend > 0.005) {
        pelvisSwayX = lerpNum(pelvisSwayX, crabCycle.pelvisSwayX, st.crabBlend);
        pelvisBobY = lerpNum(pelvisBobY, crabCycle.pelvisBobY, st.crabBlend);
        pelvisRoll = lerpNum(pelvisRoll, crabCycle.pelvisRollZ, st.crabBlend);
        pelvisPushZ = lerpNum(pelvisPushZ, crabCycle.pelvisPushZ, st.crabBlend);
      }

      const applySegmentedLeg = (legPivot, sidePrefix, gait, sideSign, crabLeg) => {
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

        let spreadRollZ = sideSign * IK_CONFIG.legSpreadHalfAngleRad;
        let outwardTwistY = -sideSign * IK_CONFIG.legTwistOutRad;

        if (st.crabBlend > 0.005 && crabLeg) {
          spreadRollZ = lerpNum(spreadRollZ, crabLeg.targetRollZ, st.crabBlend);
          thighRotX = lerpNum(thighRotX, crabLeg.thighRotX, st.crabBlend);
          shinRotX = lerpNum(shinRotX, crabLeg.shinRotX, st.crabBlend);
          outwardTwistY = lerpNum(outwardTwistY, outwardTwistY + crabLeg.hipTwistDeltaY, st.crabBlend);
        }

        // 雙重中線防穿模保險鎖
        const minClear = IK_CONFIG.crabMinMidlineClearanceRad;
        if (st.crabBlend > 0.15) {
          if (sideSign > 0.0) spreadRollZ = Math.max(minClear, spreadRollZ);
          else spreadRollZ = Math.min(-minClear, spreadRollZ);
        }

        legPivot.rotation.x = lerpNum(legPivot.rotation.x, 0.0, legAlpha);
        legPivot.rotation.z = lerpNum(legPivot.rotation.z, clampNum(spreadRollZ, -0.82, 0.82), legAlpha);

        if (seg.thigh) {
          seg.thigh.rotation.x = lerpNum(seg.thigh.rotation.x, clampNum(thighRotX, -0.55, 1.85), legAlpha);
          seg.thigh.rotation.y = lerpNum(seg.thigh.rotation.y, clampNum(outwardTwistY, -0.62, 0.62), legAlpha);
        }
        if (seg.shin) {
          seg.shin.rotation.x = lerpNum(seg.shin.rotation.x, clampNum(shinRotX, -2.20, 0.08), legAlpha);
          seg.shin.rotation.y = lerpNum(seg.shin.rotation.y, outwardTwistY * 0.32, legAlpha);
        }
      };

      applySegmentedLeg(soldier.leftLegPivot, 'Left', leftGait, -1.0, crabCycle ? crabCycle.left : null);
      applySegmentedLeg(soldier.rightLegPivot, 'Right', rightGait, 1.0, crabCycle ? crabCycle.right : null);

      // 依是否存在獨立上身節點，嚴格控制骨盆偏轉與側傾，確保槍口始終水平穩定
      const hasUpperPivot = Boolean(resolveUpperBodyPivot(soldier));
      const maxPelvisYaw = hasUpperPivot ? IK_CONFIG.crabPelvisYawMaxRad : 0.075;
      const baseCrabYaw = st.crabBlend > 0.005
        ? clampNum(-loc.rightSpeed * 0.085, -maxPelvisYaw, maxPelvisYaw) * st.crabBlend
        : 0.0;
      const dynamicStepYaw = (crabCycle && st.crabBlend > 0.005)
        ? crabCycle.pelvisYawDelta * (hasUpperPivot ? 1.0 : 0.28) * st.crabBlend
        : 0.0;

      const crabRollDamp = hasUpperPivot ? 1.0 : lerpNum(1.0, 0.32, st.crabBlend);
      const finalPelvisYaw = pelvisYaw + baseCrabYaw + dynamicStepYaw;
      const finalPelvisRoll = pelvisRoll * crabRollDamp + st.flinchRoll * 0.25;

      st.appliedPelvisYaw = finalPelvisYaw;
      st.appliedPelvisRoll = finalPelvisRoll;

      if (soldier.bodyPivot) {
        const targetBodyY = clampNum(lowStanceDrop + crouchDrop + slideDrop + pelvisBobY, -0.38, 0.05);
        const targetLeanX = IK_CONFIG.torsoForwardLeanBaseRad
          + IK_CONFIG.torsoForwardLeanMoveRad * st.moveBlend
          + IK_CONFIG.crabPelvisLeanExtraRad * st.crabBlend
          + st.flinchPitch * 0.25
          + (hasUpperPivot ? 0.0 : st.fireKick * 0.35);

        const bodyPosAlpha = expAlpha(lerpNum(22.0, 34.0, st.crabBlend), dt);
        const bodyRotAlpha = expAlpha(lerpNum(16.0, 26.0, st.crabBlend), dt);

        soldier.bodyPivot.position.x = lerpNum(soldier.bodyPivot.position.x, pelvisSwayX + idleWave * 0.002, bodyPosAlpha);
        soldier.bodyPivot.position.y = lerpNum(soldier.bodyPivot.position.y, targetBodyY, bodyPosAlpha);
        soldier.bodyPivot.position.z = lerpNum(soldier.bodyPivot.position.z, pelvisPushZ, bodyPosAlpha);

        soldier.bodyPivot.rotation.x = lerpNum(soldier.bodyPivot.rotation.x, clampNum(targetLeanX, -0.50, 0.22), bodyRotAlpha);
        soldier.bodyPivot.rotation.y = lerpNum(soldier.bodyPivot.rotation.y, finalPelvisYaw, bodyRotAlpha);
        soldier.bodyPivot.rotation.z = lerpNum(soldier.bodyPivot.rotation.z, finalPelvisRoll, bodyRotAlpha);
      }
    }

    /**
     * 上下半身解耦（Upper-Lower Dissociation）：
     * 下盤執行併步與外挪時，上半身強反向鎖穩瞄準線與水平肩線，僅疊加開火後座與受擊硬直。
     */
    _stepUpperBody(soldier, st, dt, ctx) {
      const upperPivot = resolveUpperBodyPivot(soldier);
      if (!upperPivot) return;

      const upperAlpha = expAlpha(28.0, dt);
      const hasTarget = ctx && ctx.hasTarget !== false;
      const counterScale = hasTarget ? IK_CONFIG.crabUpperCounterYawRatio : 0.55;

      const counterYaw = -st.appliedPelvisYaw * counterScale + st.flinchYaw * 0.55;
      const counterRoll = -st.appliedPelvisRoll * 0.88 + st.flinchRoll * 0.45;
      const recoilPitch = st.fireKick + st.flinchPitch * 0.65;

      upperPivot.rotation.x = lerpNum(upperPivot.rotation.x, clampNum(recoilPitch, -0.25, 0.30), upperAlpha);
      upperPivot.rotation.y = lerpNum(upperPivot.rotation.y, clampNum(counterYaw, -0.45, 0.45), upperAlpha);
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
