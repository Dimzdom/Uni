/** The two crescents of the Uni mark, tinted with the current colors. */
export default function OrbitMark() {
  return (
    <svg className="mark" viewBox="235 380 800 520" aria-hidden="true">
      <defs>
        <linearGradient id="ring" gradientUnits="userSpaceOnUse" x1="300" y1="860" x2="980" y2="420">
          <stop offset="0" style={{ stopColor: 'var(--c1)' }} />
          <stop offset="1" style={{ stopColor: 'color-mix(in oklab, var(--c1) 35%, white)' }} />
        </linearGradient>
      </defs>
      <path className="upper" fill="url(#ring)" d="M522 529C640 462 760 408 868 408C945 408 990 445 990 490C990 590 840 705 677 767C800 690 899 600 899 522C899 480 855 459 785 459C705 461 615 488 522 529Z" />
      <path className="lower" fill="url(#ring)" d="M497 596C380 645 286 730 286 802C286 848 335 873 410 873C520 873 660 820 748 772C660 800 575 821 495 821C415 821 372 795 372 752C372 698 420 642 497 596Z" />
    </svg>
  )
}

export const Star = () => (
  <svg className="sparkle" viewBox="-50 -50 100 100" aria-hidden="true">
    <path d="M0-50C6-14 14-6 50 0 14 6 6 14 0 50-6 14-14 6-50 0-14-6-6-14 0-50Z" />
  </svg>
)
