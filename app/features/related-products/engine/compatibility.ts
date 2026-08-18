import type { EngineProduct } from "../intelligence/types";
import { attributeValue, attributeValues } from "../intelligence/extract";

export type CompatibilityResult = {
  ok: boolean;
  score: number;
  evidence: string[];
  conflicts: string[];
};

export function validateCompatibility(
  source: EngineProduct,
  target: EngineProduct,
): CompatibilityResult {
  const evidence: string[] = [];
  const conflicts: string[] = [];
  let score = 0.5;

  const sourceConnector = attributeValue(source.attributes, "connector");
  const targetConnector = attributeValue(target.attributes, "connector");
  if (sourceConnector && targetConnector) {
    if (sourceConnector === targetConnector) {
      evidence.push(`connector = ${sourceConnector}`);
      score += 0.25;
    } else {
      conflicts.push(
        `Connector conflict. Device: ${sourceConnector}. Other: ${targetConnector}`,
      );
    }
  }

  const sourceModel = attributeValue(source.attributes, "model");
  const sourceFamily = attributeValue(source.attributes, "device_family");
  const targetModels = attributeValues(target.attributes, "compatible_models");
  const targetModel = attributeValue(target.attributes, "model");
  const targetRole = attributeValue(target.attributes, "role");

  if (targetRole === "accessory" && targetModels.length && sourceModel) {
    const matches = targetModels.some((model) => modelsCompatible(sourceModel, model));
    if (matches) {
      evidence.push(`compatible_models includes ${sourceModel}`);
      score += 0.3;
    } else if (targetModels.some((model) => familyOverlap(sourceFamily, model))) {
      conflicts.push(
        `compatible_model != ${sourceModel} (${targetModels.join(", ")})`,
      );
    }
  }

  if (targetRole === "accessory" && targetModel && sourceModel) {
    if (!modelsCompatible(sourceModel, targetModel) && sameDeviceFamily(source, target)) {
      conflicts.push(`compatible_model != ${sourceModel}`);
    }
  }

  if (sourceFamily && sourceFamily === attributeValue(target.attributes, "device_family")) {
    evidence.push("device family compatible");
    score += 0.1;
  }

  if (conflicts.length) {
    return { ok: false, score: 0, evidence, conflicts };
  }

  return { ok: true, score: Math.min(1, score), evidence, conflicts };
}

export function modelsCompatible(sourceModel: string, candidate: string): boolean {
  const left = sourceModel.replace(/\s+/g, " ").trim();
  const right = candidate.replace(/\s+/g, " ").trim();
  if (left === right) return true;
  if (left.startsWith(right) || right.startsWith(left)) {
    const leftGen = generation(left);
    const rightGen = generation(right);
    if (leftGen && rightGen && leftGen !== rightGen) return false;
    return true;
  }
  return false;
}

function familyOverlap(family: string | null, model: string): boolean {
  if (!family) return false;
  return model.includes(family);
}

function sameDeviceFamily(source: EngineProduct, target: EngineProduct): boolean {
  const left = attributeValue(source.attributes, "device_family");
  const right = attributeValue(target.attributes, "device_family");
  return Boolean(left && left === right);
}

function generation(model: string): string | null {
  const match = model.match(/iphone\s*(\d{1,2})/i);
  return match ? match[1] : null;
}
