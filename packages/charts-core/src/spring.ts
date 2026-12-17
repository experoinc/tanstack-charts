export interface ChartSpringOptions {
  stiffness?: number
  damping?: number
  mass?: number
  restSpeed?: number
  restDelta?: number
}

export interface ChartSpringState {
  from: number
  to: number
  /** Value units per second. */
  velocity?: number
}

export interface ChartSpringSample {
  value: number
  /** Value units per second. */
  velocity: number
  done: boolean
}

export interface ChartSpring {
  readonly options: Readonly<Required<ChartSpringOptions>>
  sample: (elapsedMs: number, state?: ChartSpringState) => ChartSpringSample
}

const defaultSpringOptions: Required<ChartSpringOptions> = {
  stiffness: 170,
  damping: 26,
  mass: 1,
  restSpeed: 0.01,
  restDelta: 0.005,
}

const defaultState: ChartSpringState = { from: 0, to: 1, velocity: 0 }

/**
 * Creates an analytic damped harmonic oscillator. Sampling is frame-rate
 * independent, and a sampled value and velocity can seed the next target.
 */
export function createChartSpring(input: ChartSpringOptions = {}): ChartSpring {
  const options = Object.freeze(resolveSpringOptions(input))
  const omega = Math.sqrt(options.stiffness / options.mass)
  const dampingRatio =
    options.damping / (2 * Math.sqrt(options.stiffness * options.mass))
  const under = dampingRatio < 1 - 1e-7
  const over = dampingRatio > 1 + 1e-7
  const decay = dampingRatio * omega
  const frequency = under
    ? omega * Math.sqrt(1 - dampingRatio * dampingRatio)
    : 0
  const root = over ? Math.sqrt(dampingRatio * dampingRatio - 1) : 0
  const slow = over ? -omega / (dampingRatio + root) : 0
  const fast = -omega * (dampingRatio + root)
  const settled = (value: number) => ({ value, velocity: 0, done: true })
  const sample = (
    elapsedMs: number,
    state: ChartSpringState = defaultState,
  ) => {
    if (elapsedMs === Number.POSITIVE_INFINITY) {
      return settled(finite(state.to, 1))
    }
    const elapsed = Number.isFinite(elapsedMs)
      ? Math.max(0, elapsedMs) / 1000
      : 0
    const from = finite(state.from, 0)
    const to = finite(state.to, 1)
    const initialVelocity = finite(state.velocity, 0)
    const displacement = from - to
    if (
      Math.abs(displacement) <= options.restDelta &&
      Math.abs(initialVelocity) <= options.restSpeed
    ) {
      return settled(to)
    }

    let offset: number
    let velocity: number

    if (under) {
      const secondary = (initialVelocity + decay * displacement) / frequency
      const cosine = Math.cos(frequency * elapsed)
      const sine = Math.sin(frequency * elapsed)
      const envelope = Math.exp(-decay * elapsed)
      offset = envelope * (displacement * cosine + secondary * sine)
      velocity =
        envelope *
        ((secondary * frequency - decay * displacement) * cosine +
          (-displacement * frequency - decay * secondary) * sine)
    } else if (over) {
      const slowWeight = (initialVelocity - fast * displacement) / (slow - fast)
      const fastWeight = displacement - slowWeight
      const slowEnvelope = Math.exp(slow * elapsed)
      const fastEnvelope = Math.exp(fast * elapsed)
      offset = slowWeight * slowEnvelope + fastWeight * fastEnvelope
      velocity =
        slow * slowWeight * slowEnvelope + fast * fastWeight * fastEnvelope
    } else {
      const secondary = initialVelocity + omega * displacement
      const envelope = Math.exp(-omega * elapsed)
      offset = (displacement + secondary * elapsed) * envelope
      velocity =
        (secondary - omega * (displacement + secondary * elapsed)) * envelope
    }

    if (!Number.isFinite(offset) || !Number.isFinite(velocity)) {
      return settled(to)
    }
    const done =
      Math.abs(offset) <= options.restDelta &&
      Math.abs(velocity) <= options.restSpeed
    return done ? settled(to) : { value: to + offset, velocity, done }
  }
  return { options, sample }
}

function resolveSpringOptions(
  input: ChartSpringOptions,
): Required<ChartSpringOptions> {
  return {
    stiffness: positive(input.stiffness, defaultSpringOptions.stiffness),
    damping: nonNegative(input.damping, defaultSpringOptions.damping),
    mass: positive(input.mass, defaultSpringOptions.mass),
    restSpeed: positive(input.restSpeed, defaultSpringOptions.restSpeed),
    restDelta: positive(input.restDelta, defaultSpringOptions.restDelta),
  }
}

function finite(value: number | undefined, fallback: number) {
  return value !== undefined && Number.isFinite(value) ? value : fallback
}

function positive(value: number | undefined, fallback: number) {
  const resolved = finite(value, fallback)
  return resolved > 0 ? resolved : fallback
}

function nonNegative(value: number | undefined, fallback: number) {
  return Math.max(0, finite(value, fallback))
}
