import { createContext, useCallback, useContext, type ReactNode } from "react";
import { DEFAULT_TIMEZONE, formatUtcStamp } from "../../format";
import { resolveTimeZone } from "../timezones";

const TimezoneContext = createContext(DEFAULT_TIMEZONE);

export function ControlTimezoneProvider({
  timeZone,
  children,
}: {
  timeZone?: string | null;
  children: ReactNode;
}) {
  return (
    <TimezoneContext.Provider value={resolveTimeZone(timeZone)}>
      {children}
    </TimezoneContext.Provider>
  );
}

/** Formats timestamps in the timezone chosen under Settings. */
export function useFormatStamp() {
  const timeZone = useContext(TimezoneContext);
  return useCallback(
    (value: string | Date | null | undefined, empty?: string) =>
      formatUtcStamp(value, empty, timeZone),
    [timeZone],
  );
}
