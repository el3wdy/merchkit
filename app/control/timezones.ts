import { DEFAULT_TIMEZONE } from "../format";

export { DEFAULT_TIMEZONE };

/**
 * Timezones offered in Settings. Kuwait is first because it is the platform
 * default. Offsets in labels are standard time; DST zones still convert
 * correctly at format time.
 */
export const TIMEZONE_OPTIONS = [
  { value: "Asia/Kuwait", label: "Kuwait (GMT+3)" },
  { value: "Asia/Riyadh", label: "Riyadh (GMT+3)" },
  { value: "Asia/Bahrain", label: "Bahrain (GMT+3)" },
  { value: "Asia/Qatar", label: "Qatar (GMT+3)" },
  { value: "Asia/Baghdad", label: "Baghdad (GMT+3)" },
  { value: "Asia/Amman", label: "Amman" },
  { value: "Asia/Beirut", label: "Beirut" },
  { value: "Asia/Dubai", label: "Dubai (GMT+4)" },
  { value: "Asia/Muscat", label: "Muscat (GMT+4)" },
  { value: "UTC", label: "UTC" },
  { value: "Europe/London", label: "London" },
  { value: "Europe/Paris", label: "Paris" },
  { value: "Africa/Cairo", label: "Cairo" },
  { value: "Asia/Kolkata", label: "India (GMT+5:30)" },
  { value: "Asia/Singapore", label: "Singapore (GMT+8)" },
  { value: "Australia/Sydney", label: "Sydney" },
  { value: "America/New_York", label: "New York" },
  { value: "America/Chicago", label: "Chicago" },
  { value: "America/Denver", label: "Denver" },
  { value: "America/Los_Angeles", label: "Los Angeles" },
  { value: "America/Toronto", label: "Toronto" },
] as const;

export function resolveTimeZone(value: string | null | undefined): string {
  if (value && TIMEZONE_OPTIONS.some((option) => option.value === value)) {
    return value;
  }
  return DEFAULT_TIMEZONE;
}

export const TIMEZONE_SELECT_OPTIONS = TIMEZONE_OPTIONS.map((option) => ({
  label: option.label,
  value: option.value,
}));
