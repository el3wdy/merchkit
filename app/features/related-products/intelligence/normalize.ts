const ATTRIBUTE_ALIASES: Record<string, string> = {
  compatible_models: "compatible_models",
  compatible_model: "compatible_models",
  supported_devices: "compatible_models",
  works_with: "compatible_models",
  device_compatibility: "compatible_models",
  compatibility: "compatible_models",
  connector: "connector",
  port: "connector",
  charging_port: "connector",
  brand: "brand",
  vendor: "brand",
  model: "model",
  series: "series",
  generation: "generation",
  device_family: "device_family",
  family: "device_family",
  pack_size: "pack_size",
  pack: "pack_size",
  quantity: "pack_size",
  material: "material",
  color: "color",
  colour: "color",
  size: "size",
  capacity: "capacity",
  mount_type: "mount_type",
  power_type: "power_type",
  gender: "gender",
  age_group: "age_group",
};

const CONNECTOR_ALIASES: Record<string, string> = {
  "usb-c": "usb-c",
  usbc: "usb-c",
  "usb c": "usb-c",
  "type-c": "usb-c",
  typec: "usb-c",
  lightning: "lightning",
  "usb-a": "usb-a",
  usba: "usb-a",
  "micro-usb": "micro-usb",
  microusb: "micro-usb",
};

export function normalizeAttributeName(raw: string): string {
  const key = slug(raw);
  return ATTRIBUTE_ALIASES[key] ?? key;
}

export function normalizeValue(attribute: string, raw: string): string {
  const value = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (attribute === "connector") {
    const compact = value.replace(/[\s_]+/g, "-");
    return CONNECTOR_ALIASES[value] ?? CONNECTOR_ALIASES[compact] ?? compact;
  }
  if (attribute === "compatible_models" || attribute === "model") {
    return normalizeModel(value);
  }
  if (attribute === "generation") {
    const match = value.match(/(\d+)/);
    return match ? match[1] : value;
  }
  if (attribute === "pack_size") {
    const match = value.match(/(\d+)/);
    return match ? match[1] : value;
  }
  return value;
}

export function normalizeModel(value: string): string {
  return value
    .toLowerCase()
    .replace(/apple\s+/g, "")
    .replace(/\s+/g, " ")
    .replace(/iphone\s*/g, "iphone ")
    .trim();
}

export function slug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f]+/gi, "_")
    .replace(/^_+|_+$/g, "");
}

export function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 1);
}
