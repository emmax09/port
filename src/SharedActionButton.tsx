import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';

type ActionButtonBaseProps = {
  label: ReactNode;
  icon?: ReactNode;
  variant?: 'standard' | 'hero' | 'header';
  className?: string;
  iconClassName?: string;
};

type ActionButtonLinkProps = ActionButtonBaseProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children' | 'className' | 'href'> & {
    href: string;
  };

type ActionButtonElementProps = ActionButtonBaseProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className'> & {
    href?: never;
  };

export type SharedActionButtonProps = ActionButtonLinkProps | ActionButtonElementProps;

const diagonalArrow = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7 17 17 7M8 7h9v9" />
  </svg>
);

export default function SharedActionButton(props: SharedActionButtonProps) {
  const {
    label,
    icon = diagonalArrow,
    variant = 'standard',
    className = '',
    iconClassName = '',
    href,
    ...attributes
  } = props;

  const variantClasses = variant === 'header'
    ? 'nav-cta'
    : variant === 'hero'
      ? 'hero-project-button'
      : '';
  const rootClassName = [variantClasses, 'shared-action-button', `shared-action-button--${variant}`, className]
    .filter(Boolean)
    .join(' ');
  const labelClassName = `project-button-label${variant === 'hero' ? ' hero-button-label' : ''}`;
  const arrowClassName = [
    'project-button-arrow',
    variant === 'hero' ? 'hero-button-arrow' : '',
    variant === 'header' ? 'nav-button-arrow' : '',
    iconClassName,
  ].filter(Boolean).join(' ');

  const content = (
    <>
      <span className={labelClassName}>{label}</span>
      <span className={arrowClassName} aria-hidden="true">{icon}</span>
    </>
  );

  if (typeof href === 'string') {
    return <a {...attributes as AnchorHTMLAttributes<HTMLAnchorElement>} href={href} className={rootClassName}>{content}</a>;
  }

  const buttonAttributes = attributes as ButtonHTMLAttributes<HTMLButtonElement>;
  return <button {...buttonAttributes} type={buttonAttributes.type || 'button'} className={rootClassName}>{content}</button>;
}
