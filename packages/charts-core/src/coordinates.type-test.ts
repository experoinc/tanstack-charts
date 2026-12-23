import type { ChartInteractionController, ResolvedScale } from './index'
import type { ClientPosition, ScenePosition } from './coordinates-internal'
import type { InteractionAxis } from './interaction-axis-internal'
import { scalePosition } from './interaction'
import { svgClientToScene } from './svg-coordinates'

function checkPointerConversions(
  controller: ChartInteractionController,
  scale: ResolvedScale,
  axis: InteractionAxis<number>,
  client: ClientPosition,
  position: ScenePosition,
  surface: SVGSVGElement,
  scene: Parameters<typeof svgClientToScene>[1],
) {
  // Existing public numeric calls must remain assignable.
  const hit = controller.clientToScene(64, 88)
  if (hit) scale.invert?.(hit.x)
  controller.resolvePointer(scale.map(1), 0)
  svgClientToScene(surface, scene, client.x, client.y)
  axis.invert(position.x)
  scale.invert?.(scalePosition(scale, position.x))
  // @ts-expect-error A scene point already accounts for the screen transform.
  svgClientToScene(surface, scene, position.x, position.y)
  // @ts-expect-error The interaction axis accepts scene coordinates.
  axis.invert(client.x)
  // @ts-expect-error Scale output must be projected into the scene first.
  axis.invert(scalePosition(scale, position.x))
}
void checkPointerConversions
