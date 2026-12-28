const paths = {
  wallet:
    "M20 8V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6 M21 12h-4a2 2 0 0 0 0 4h4",
  agents:
    "M12 3v4 M10 3h4 M7 7h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3Z M1.5 12v3 M22.5 12v3 M9 12v2 M15 12v2",
  settings:
    "M3 7h4m5 0h9M3 17h9m5 0h4M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM17 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  network: "M2 8l10-5 10 5-10 5L2 8Zm0 4 10 5 10-5M2 16l10 5 10-5",
  folder: "M3 18V6a1 1 0 0 1 1-1h5l2 3h8a1 1 0 0 1 1 1v2M3 19l3-8h16l-3 8H3Z",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  refresh: "M20 10A8 8 0 1 0 19 16M20 5v5h-5",
  check: "M4 12l5 5L20 6",
  background: "M20 15A9 9 0 0 1 9 4a8.5 8.5 0 1 0 11 11Z",
  power: "M12 3v9M6 6a9 9 0 1 0 12 0",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
