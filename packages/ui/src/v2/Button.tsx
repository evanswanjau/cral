import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./icons.js";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "boost";
export type ButtonSize = "lg" | "md" | "sm";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Keeps the button's width and shows a spinner; the click is ignored. */
  loading?: boolean;
  icon?: IconName | undefined;
  /** Icon after the label instead of before it. */
  trailingIcon?: IconName | undefined;
  /** Full width of its container. */
  block?: boolean;
  children?: ReactNode;
}

/**
 * One primary per view. Heights 52 / 44 / 36; the 36 one still has a 44 px
 * hit area. "boost" is the only skewed control in the product (paid, never
 * trust): the face skews, the label is counter-skewed upright.
 */
export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  icon,
  trailingIcon,
  block,
  className,
  children,
  disabled,
  onClick,
  type = "button",
  ...rest
}: ButtonProps): JSX.Element {
  const cls = ["cr-btn", `cr-btn--${variant}`, `cr-btn--${size}`, block && "cr-btn--block", loading && "is-loading", className]
    .filter(Boolean)
    .join(" ");
  const iconSize = size === "lg" ? 20 : 18;
  return (
    <button
      type={type}
      className={cls}
      disabled={disabled}
      aria-busy={loading || undefined}
      onClick={loading ? undefined : onClick}
      {...rest}
    >
      <span className="cr-btn__face">
        {icon && <Icon name={icon} size={iconSize} />}
        {children != null && <span className="cr-btn__label">{children}</span>}
        {trailingIcon && <Icon name={trailingIcon} size={iconSize} />}
      </span>
      {loading && <span className="cr-btn__spinner" aria-hidden="true" />}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  /** Read out instead of a visible label. */
  label: string;
  tone?: "plain" | "solid";
}

/** A round 44 px icon-only button. */
export function IconButton({ icon, label, tone = "plain", className, type = "button", ...rest }: IconButtonProps): JSX.Element {
  return (
    <button type={type} aria-label={label} title={label} className={["cr-iconbtn", `cr-iconbtn--${tone}`, className].filter(Boolean).join(" ")} {...rest}>
      <Icon name={icon} size={20} />
    </button>
  );
}
