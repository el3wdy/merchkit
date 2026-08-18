import type { loader } from "../../routes/control.stores.$id";

/** Loader payload for the store detail route, shared by every tab. */
export type StoreDetailData = Awaited<ReturnType<typeof loader>>;

export type StoreTabProps = {
  data: StoreDetailData;
  /** Builds an href to another tab of this same store. */
  href: (tab: string) => string;
  /** True when the staff member holds the capability. */
  can: (capability: string) => boolean;
};
