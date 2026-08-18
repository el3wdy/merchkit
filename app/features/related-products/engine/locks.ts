import type { RelationshipEdge } from "../intelligence/types";

export function edgesToPersist(
  edges: RelationshipEdge[],
  lockedKeys: Set<string>,
  type?: string,
): RelationshipEdge[] {
  return edges.filter(
    (edge) =>
      !lockedKeys.has(`${edge.targetGid}:${edge.type}`) &&
      (!type || edge.type === type),
  );
}
