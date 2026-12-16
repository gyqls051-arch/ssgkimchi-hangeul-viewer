import type { ReactNode } from 'react'

const PATHS = {
  document: <path d="M5 2h9l5 5v15H5ZM14 2v6h5m-10 5h6m-6 4h5" />,
  folder: <path d="M2 7Q2 4 5 4h5l3 3h6q3 0 3 3v7q0 3-3 3H5q-3 0-3-3ZM2 10h20" />,
  alert: <path d="M12 3.5 2.5 20h19zM12 10v4.5M12 17.2v.1" />,
  close: <path d="M5 5l14 14M5 19 19 5" />,
  check: <path d="M4 12l5 5L20 6" />,
  bin: <path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7" />,
  retry: <path d="M3 4v6h6M3 10a9 9 0 1 1 1 7" />,
  save: <path d="M12 2v13m-5-5 5 5 5-5M4 16v5h16v-5" />,
  previous: <path d="M20 12H4m6-6-6 6 6 6" />,
  next: <path d="M4 12h16m-6-6 6 6-6 6" />,
  up: <path d="M12 20V4M6 10l6-6 6 6" />,
  down: <path d="M12 4v16m-6-6 6 6 6-6" />,
  minus: <path d="M5 12h14" />,
  plus: <path d="M5 12h14M12 5v14" />,
  more: <path d="M4 7h16M4 12h16M4 17h16" />,
  thumbnails: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
} satisfies Record<string, ReactNode>

interface Props {
  name: keyof typeof PATHS
  size?: number
}

/** 앱 공용 선 아이콘. 항상 장식이며, 이름은 감싸는 버튼의 글자나 aria-label 이 맡는다. */
export default function Icon({ name, size = 20 }: Props) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  )
}
