import Link from "next/link";
import s from "./business.module.css";

const icons = {
  phone: <path d="M5 3h14v18H5zM11 18h2" />,
  more: <path strokeWidth="3" d="M12 4v.1m0 8v.1m0 8v.1" />,
  check: <path d="m4 12 5 5 11-11" />,
  search: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="m15 15 6 6" />
    </>
  ),
  back: <path d="m15 5-7 7 7 7" />,
  down: <path d="m6 9 6 6 6-6" />,
  close: <path d="M5 5l14 14M5 19 19 5" />,
  plus: <path d="M5 12h14M12 5v14" />,
  minus: <path d="M5 12h14" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 11v5m0-9v.5" />
    </>
  ),
  region: (
    <>
      <path d="M19.7 10c0 5-7.7 12-7.7 12S4.3 15 4.3 10a7.7 7.7 0 0 1 15.4 0Z" />
      <circle className={s.mark} cx="12" cy="10" r="2.7" />
    </>
  ),
  hours: (
    <>
      <circle cx="12" cy="12" r="9.3" />
      <path className={s.mark} d="M12 6.6V12l3.8 2.2" />
    </>
  ),
  work: (
    <>
      <path d="M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" />
      <rect x="8" y="2.5" width="8" height="5" rx="1.3" fill="white" />
      <path className={s.mark} d="M8 12h8m-8 4h5" />
    </>
  ),
  intake: (
    <>
      <rect x="3" y="4.5" width="18" height="16.5" rx="3" />
      <path d="M7 2v5m10-5v5M3 10h18" />
      <path className={s.mark} d="m9 15 2 2 4-4" />
    </>
  ),
  business: (
    <>
      <path d="M4 11v10h16V11M2 9l2-6h16l2 6c0 3-4 4-5 1.2-1 2.6-4 2.6-5 0-1 2.6-4 2.6-5 0C6 13 2 12 2 9ZM9 21v-6h5v6" />
    </>
  ),
  alarm: (
    <>
      <path d="M4 17h16l-2-3V9a6 6 0 0 0-12 0v5l-2 3Zm6 3c1 1.5 3 1.5 4 0" />
    </>
  ),
  install: (
    <>
      <rect x="5" y="2" width="14" height="20" rx="3" />
      <path d="M10 19h4M12 7v7m-3.5-3.5h7" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="13" height="13" rx="2" />
      <path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2" />
    </>
  ),
  send: (
    <>
      <path d="M12 15V2m-4 4 4-4 4 4M7 10H4v11h16V10h-3" />
    </>
  ),
  outside: (
    <>
      <path d="M10 5H4v15h15v-6M13 3h8v8m0-8-11 11" />
    </>
  ),
};

export function Row({
  icon,
  name,
  value,
  href,
  onClick,
}: {
  icon: keyof typeof icons;
  name: string;
  value?: string;
  href?: string;
  onClick?: () => void;
}) {
  const children = (
    <>
      <Icon name={icon} />
      <span className={s.line}>
        <span className={s.name}>{name}</span>
        {value && <span className={s.value}>{value}</span>}
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="m7 4 6 6-6 6" />
        </svg>
      </span>
    </>
  );
  if (href && icon === "outside")
    return (
      <a className={s.row} href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    );
  return href ? (
    <Link href={href} className={s.row}>
      {children}
    </Link>
  ) : (
    <button type="button" className={s.row} onClick={onClick}>
      {children}
    </button>
  );
}

export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {icons[name]}
    </svg>
  );
}

export function DetailHeader({
  title,
  href,
  onBack,
  disabled,
  backLabel = "업체 운영으로",
}: {
  title: string;
  href?: string;
  onBack?: () => void;
  disabled?: boolean;
  backLabel?: string;
}) {
  return (
    <header className={s.detailBar}>
      {href ? (
        <Link href={href} aria-label={backLabel}>
          <Icon name="back" />
        </Link>
      ) : (
        <button
          type="button"
          disabled={disabled}
          aria-label={backLabel}
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
      )}
      <h1>{title}</h1>
    </header>
  );
}
