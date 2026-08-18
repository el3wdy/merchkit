import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useNavigation, useSubmit } from "react-router";
import { BlockStack, Button, Modal, Text, TextField } from "@shopify/polaris";
import type { ButtonProps } from "@shopify/polaris";

type ConfirmActionProps = {
  /** Form `intent` the control action handler dispatches on. */
  intent: string;
  /** Button label, also used as the modal's primary action label. */
  label: string;
  /** Modal heading. Defaults to the button label. */
  title?: string;
  /** What the merchant-facing consequence is. Shown in the modal body. */
  description: ReactNode;
  /** Extra hidden fields submitted alongside `intent`. */
  extra?: Record<string, string>;
  /** Renders the confirm button and modal action in the destructive tone. */
  destructive?: boolean;
  /**
   * Require the operator to type CONFIRM. Set this for the actions whose server
   * handlers reject anything else (`sync_full`, `delete_metafield`).
   */
  requireTypedConfirmation?: boolean;
  disabled?: boolean;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  /** Submit target when the action lives on another route. */
  action?: string;
  /**
   * When set, the parent owns the trigger (Page header actions). The modal
   * still lives here so confirmation copy stays in one place.
   */
  hideTrigger?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/**
 * Shopify-style confirmation flow for consequential actions: a button that
 * opens a Modal explaining the effect before anything is submitted. Replaces
 * the old inline "type CONFIRM next to a button" row.
 */
export function ConfirmAction({
  intent,
  label,
  title,
  description,
  extra,
  destructive,
  requireTypedConfirmation,
  disabled,
  variant,
  size,
  action,
  hideTrigger,
  open: openProp,
  onOpenChange,
}: ConfirmActionProps) {
  const submit = useSubmit();
  const navigation = useNavigation();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const fieldId = useId();
  const submitting = useRef(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : uncontrolledOpen;
  const busy =
    navigation.state !== "idle" &&
    navigation.formMethod != null &&
    navigation.formMethod.toUpperCase() !== "GET" &&
    String(navigation.formData?.get("intent") ?? "") === intent;

  useEffect(() => {
    if (navigation.state === "idle") submitting.current = false;
  }, [navigation.state]);

  const setOpen = useCallback(
    (next: boolean) => {
      if (!controlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [controlled, onOpenChange],
  );

  const close = useCallback(() => {
    setOpen(false);
    setTyped("");
  }, [setOpen]);

  const confirmed = !requireTypedConfirmation || typed.trim() === "CONFIRM";

  const handleConfirm = useCallback(() => {
    if (!confirmed || submitting.current || busy) return;
    submitting.current = true;
    const data = new FormData();
    data.set("intent", intent);
    if (requireTypedConfirmation) data.set("confirm", "CONFIRM");
    for (const [key, value] of Object.entries(extra ?? {})) data.set(key, value);
    submit(data, { method: "post", ...(action ? { action } : {}) });
    close();
  }, [action, busy, close, confirmed, extra, intent, requireTypedConfirmation, submit]);

  return (
    <>
      {hideTrigger ? null : (
        <Button
          onClick={() => setOpen(true)}
          disabled={disabled}
          size={size}
          tone={destructive ? "critical" : undefined}
          variant={variant ?? (destructive ? "primary" : undefined)}
        >
          {label}
        </Button>
      )}
      <Modal
        open={open}
        onClose={close}
        title={title ?? label}
        primaryAction={{
          content: label,
          onAction: handleConfirm,
          destructive,
          disabled: !confirmed || busy,
          loading: busy,
        }}
        secondaryActions={[{ content: "Cancel", onAction: close }]}
      >
        <Modal.Section>
          <BlockStack gap="400">
            {typeof description === "string" ? (
              <Text as="p" variant="bodyMd">
                {description}
              </Text>
            ) : (
              description
            )}
            {requireTypedConfirmation ? (
              <TextField
                id={fieldId}
                label="Type CONFIRM to continue"
                value={typed}
                onChange={setTyped}
                autoComplete="off"
              />
            ) : null}
          </BlockStack>
        </Modal.Section>
      </Modal>
    </>
  );
}
