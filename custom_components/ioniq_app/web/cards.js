// Karten im Stil der Ioniq-App für die Dashboards von Home Assistant. Eine Datei, ohne Baukasten.
// Symbole: Lucide (ISC-Lizenz). Schrift: Inter (SIL Open Font License 1.1).
const BASE = new URL(".", import.meta.url).href;
const ICONS = {"house":"<path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\"/><path d=\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/>","heart-pulse":"<path d=\"M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5\"/><path d=\"M3.22 13H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27\"/>","heart":"<path d=\"M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5\"/>","car":"<path d=\"M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2\"/><circle cx=\"7\" cy=\"17\" r=\"2\"/><path d=\"M9 17h6\"/><circle cx=\"17\" cy=\"17\" r=\"2\"/>","server":"<rect width=\"20\" height=\"8\" x=\"2\" y=\"2\" rx=\"2\" ry=\"2\"/><rect width=\"20\" height=\"8\" x=\"2\" y=\"14\" rx=\"2\" ry=\"2\"/><line x1=\"6\" x2=\"6.01\" y1=\"6\" y2=\"6\"/><line x1=\"6\" x2=\"6.01\" y1=\"18\" y2=\"18\"/>","cloud-sun":"<path d=\"M12 2v2\"/><path d=\"m4.93 4.93 1.41 1.41\"/><path d=\"M20 12h2\"/><path d=\"m19.07 4.93-1.41 1.41\"/><path d=\"M15.947 12.65a4 4 0 0 0-5.925-4.128\"/><path d=\"M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6\"/>","cloud-moon":"<path d=\"M13 16a3 3 0 0 1 0 6H7a5 5 0 1 1 4.9-6z\"/><path d=\"M18.376 14.512a6 6 0 0 0 3.461-4.127c.148-.625-.659-.97-1.248-.714a4 4 0 0 1-5.259-5.26c.255-.589-.09-1.395-.716-1.248a6 6 0 0 0-4.594 5.36\"/>","sun":"<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2\"/><path d=\"M12 20v2\"/><path d=\"m4.93 4.93 1.41 1.41\"/><path d=\"m17.66 17.66 1.41 1.41\"/><path d=\"M2 12h2\"/><path d=\"M20 12h2\"/><path d=\"m6.34 17.66-1.41 1.41\"/><path d=\"m19.07 4.93-1.41 1.41\"/>","moon":"<path d=\"M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401\"/>","cloud":"<path d=\"M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9\"/>","cloud-rain":"<path d=\"M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242\"/><path d=\"M16 14v6\"/><path d=\"M8 14v6\"/><path d=\"M12 16v6\"/>","cloud-rain-wind":"<path d=\"M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242\"/><path d=\"m9.2 22 3-7\"/><path d=\"m9 13-3 7\"/><path d=\"m17 13-3 7\"/>","cloud-snow":"<path d=\"M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242\"/><path d=\"M8 15h.01\"/><path d=\"M8 19h.01\"/><path d=\"M12 17h.01\"/><path d=\"M12 21h.01\"/><path d=\"M16 15h.01\"/><path d=\"M16 19h.01\"/>","cloud-fog":"<path d=\"M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242\"/><path d=\"M16 17H7\"/><path d=\"M17 21H9\"/>","cloud-hail":"<path d=\"M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242\"/><path d=\"M16 14v2\"/><path d=\"M8 14v2\"/><path d=\"M16 20h.01\"/><path d=\"M8 20h.01\"/><path d=\"M12 16v2\"/><path d=\"M12 22h.01\"/>","cloud-lightning":"<path d=\"M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973\"/><path d=\"m13 12-3 5h4l-3 5\"/>","wind":"<path d=\"M12.8 19.6A2 2 0 1 0 14 16H2\"/><path d=\"M17.5 8a2.5 2.5 0 1 1 2 4H2\"/><path d=\"M9.8 4.4A2 2 0 1 1 11 8H2\"/>","snowflake":"<path d=\"m10 20-1.25-2.5L6 18\"/><path d=\"M10 4 8.75 6.5 6 6\"/><path d=\"m14 20 1.25-2.5L18 18\"/><path d=\"m14 4 1.25 2.5L18 6\"/><path d=\"m17 21-3-6h-4\"/><path d=\"m17 3-3 6 1.5 3\"/><path d=\"M2 12h6.5L10 9\"/><path d=\"m20 10-1.5 2 1.5 2\"/><path d=\"M22 12h-6.5L14 15\"/><path d=\"m4 10 1.5 2L4 14\"/><path d=\"m7 21 3-6-1.5-3\"/><path d=\"m7 3 3 6h4\"/>","umbrella":"<path d=\"M12 13v7a2 2 0 0 0 4 0\"/><path d=\"M12 2v2\"/><path d=\"M20.992 13a1 1 0 0 0 .97-1.274 10.284 10.284 0 0 0-19.923 0A1 1 0 0 0 3 13z\"/>","bed":"<path d=\"M2 4v16\"/><path d=\"M2 8h18a2 2 0 0 1 2 2v10\"/><path d=\"M2 17h20\"/><path d=\"M6 8v9\"/>","footprints":"<path d=\"M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0\"/><path d=\"M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0\"/><path d=\"M16 17h4\"/><path d=\"M4 13h4\"/>","bike":"<path d=\"M12 17.5v-2.672a2 2 0 0 0-.586-1.414l-2.006-2.006a.5.5 0 0 1 .053-.754l3.116-2.337a.5.5 0 0 1 .716.123l1.113 1.67a2 2 0 0 0 1.664.89H17\"/><circle cx=\"16\" cy=\"5\" r=\"1\" fill=\"currentColor\"/><circle cx=\"18.5\" cy=\"17.5\" r=\"3.5\"/><circle cx=\"5.5\" cy=\"17.5\" r=\"3.5\"/>","activity":"<path d=\"M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2\"/>","dumbbell":"<path d=\"M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z\"/><path d=\"m2.5 21.5 1.4-1.4\"/><path d=\"m20.1 3.9 1.4-1.4\"/><path d=\"M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z\"/><path d=\"m9.6 14.4 4.8-4.8\"/>","weight":"<circle cx=\"12\" cy=\"5\" r=\"3\"/><path d=\"M6.5 8a2 2 0 0 0-1.905 1.46L2.1 18.5A2 2 0 0 0 4 21h16a2 2 0 0 0 1.925-2.54L19.4 9.5A2 2 0 0 0 17.48 8Z\"/>","flame":"<path d=\"M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4\"/>","beef":"<path d=\"M16.4 13.7A6.5 6.5 0 1 0 6.28 6.6c-1.1 3.13-.78 3.9-3.18 6.08A3 3 0 0 0 5 18c4 0 8.4-1.8 11.4-4.3\"/><path d=\"m18.5 6 1.754 3.5a6.48 6.48 0 0 1-1.854 8.2C15.4 20.2 11 22 7 22a3 3 0 0 1-2.68-1.66L2.4 16.5\"/><circle cx=\"12.5\" cy=\"8.5\" r=\"2.5\"/>","droplet":"<path d=\"M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 0 0 7 7\"/>","shopping-cart":"<path d=\"m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18\"/><path d=\"M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25\"/><circle cx=\"18\" cy=\"20\" r=\"2\"/><circle cx=\"8\" cy=\"20\" r=\"2\"/>","calendar":"<path d=\"M8 2v3\"/><path d=\"M16 2v3\"/><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\"/><path d=\"M3 9h18\"/>","clock":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 6v6l4 2\"/>","map-pin":"<path d=\"M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0\"/><circle cx=\"12\" cy=\"10\" r=\"3\"/>","navigation":"<path d=\"M10.03 15.76a3 3 0 0 0-1.8-1.8l-5.71-2.08a1 1 0 0 1 .1-1.8l17-7a1 1 0 0 1 1.3 1.3l-7 17a1 1 0 0 1-1.86-.04z\"/>","route":"<path d=\"M9 5h8.5a1 1 0 0 1 0 7h-11a1 1 0 0 0 0 7H15\"/><circle cx=\"18\" cy=\"19\" r=\"3\"/><circle cx=\"6\" cy=\"5\" r=\"3\"/>","bell":"<path d=\"M10.268 21a2 2 0 0 0 3.464 0\"/><path d=\"M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326\"/>","sliders-horizontal":"<path d=\"M10 5H3\"/><path d=\"M12 19H3\"/><path d=\"M14 3v4\"/><path d=\"M16 17v4\"/><path d=\"M21 12h-9\"/><path d=\"M21 19h-5\"/><path d=\"M21 5h-7\"/><path d=\"M8 10v4\"/><path d=\"M8 12H3\"/>","plane":"<path d=\"M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2\"/>","rocket":"<path d=\"M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5\"/><path d=\"M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09\"/><path d=\"M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z\"/><path d=\"M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05\"/>","satellite":"<path d=\"m13.5 6.5-3.148-3.148a1.205 1.205 0 0 0-1.704 0L6.352 5.648a1.205 1.205 0 0 0 0 1.704L9.5 10.5\"/><path d=\"M16.5 7.5 19 5\"/><path d=\"m17.5 10.5 3.148 3.148a1.205 1.205 0 0 1 0 1.704l-2.296 2.296a1.205 1.205 0 0 1-1.704 0L13.5 14.5\"/><path d=\"M9 21a6 6 0 0 0-6-6\"/><path d=\"M9.352 10.648a1.205 1.205 0 0 0 0 1.704l2.296 2.296a1.205 1.205 0 0 0 1.704 0l4.296-4.296a1.205 1.205 0 0 0 0-1.704l-2.296-2.296a1.205 1.205 0 0 0-1.704 0z\"/>","sparkles":"<path d=\"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z\"/><path d=\"M20 2v4\"/><path d=\"M22 4h-4\"/><circle cx=\"4\" cy=\"20\" r=\"2\"/>","hard-drive":"<path d=\"M10 16h.01\"/><path d=\"M2.212 11.577a2 2 0 0 0-.212.896V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5.527a2 2 0 0 0-.212-.896L18.55 5.11A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z\"/><path d=\"M21.946 12.013H2.054\"/><path d=\"M6 16h.01\"/>","cpu":"<path d=\"M12 20v2\"/><path d=\"M12 2v2\"/><path d=\"M17 20v2\"/><path d=\"M17 2v2\"/><path d=\"M2 12h2\"/><path d=\"M2 17h2\"/><path d=\"M2 7h2\"/><path d=\"M20 12h2\"/><path d=\"M20 17h2\"/><path d=\"M20 7h2\"/><path d=\"M7 20v2\"/><path d=\"M7 2v2\"/><rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"2\"/><rect x=\"8\" y=\"8\" width=\"8\" height=\"8\" rx=\"1\"/>","cloud-upload":"<path d=\"M12 13v8\"/><path d=\"M5 16.75A7 7 0 1 1 15.71 9h1.79a4.5 4.5 0 0 1 1.5 8.742\"/><path d=\"m9 16 3-3 3 3\"/>","shield-check":"<path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"/><path d=\"m9 12 2 2 4-4\"/>","refresh-cw":"<path d=\"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8\"/><path d=\"M21 3v5h-5\"/><path d=\"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16\"/><path d=\"M8 16H3v5\"/>","triangle-alert":"<path d=\"m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3\"/><path d=\"M12 9v4\"/><path d=\"M12 17h.01\"/>","play":"<path d=\"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z\"/>","pause":"<rect x=\"14\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\"/><rect x=\"5\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\"/>","skip-forward":"<path d=\"M21 4v16\"/><path d=\"M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z\"/>","skip-back":"<path d=\"M17.971 4.285A2 2 0 0 1 21 6v12a2 2 0 0 1-3.029 1.715l-9.997-5.998a2 2 0 0 1-.003-3.432z\"/><path d=\"M3 20V4\"/>","music":"<path d=\"M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19\"/><circle cx=\"18\" cy=\"16\" r=\"3\"/><circle cx=\"6\" cy=\"19\" r=\"3\"/>","chevron-right":"<path d=\"m9 18 6-6-6-6\"/>","check":"<path d=\"M20 6 9 17l-5-5\"/>","plus":"<path d=\"M5 12h14\"/><path d=\"M12 5v14\"/>","briefcase":"<path d=\"M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16\"/><rect width=\"20\" height=\"14\" x=\"2\" y=\"6\" rx=\"2\"/>","battery-charging":"<path d=\"m11 7-3 5h4l-3 5\"/><path d=\"M14.856 6H16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.935\"/><path d=\"M22 14v-4\"/><path d=\"M5.14 18H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2.936\"/>","lock":"<rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\"/><path d=\"M7 11V7a5 5 0 0 1 10 0v4\"/>","zap":"<path d=\"M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z\"/>","send":"<path d=\"M10.03 15.76a3 3 0 0 0-1.8-1.8l-5.71-2.08a1 1 0 0 1 .1-1.8l17-7a1 1 0 0 1 1.3 1.3l-7 17a1 1 0 0 1-1.86-.04z\"/><path d=\"M20.7 3.3 9.34 14.66\"/>","mountain":"<path d=\"M9.895 2.553a1 1 0 0 0-1.777-.021l-.061.135-6 17A1 1 0 0 0 3 21h18a1 1 0 0 0 .942-1.336l-5-14a1 1 0 0 0-1.717-.296l-1.208 1.993a1 1 0 0 1-1.752-.067z\"/>","gauge":"<path d=\"m12 14 4-4\"/><path d=\"M3.34 19a10 10 0 1 1 17.32 0\"/>","percent":"<line x1=\"19\" x2=\"5\" y1=\"5\" y2=\"19\"/><circle cx=\"6.5\" cy=\"6.5\" r=\"2.5\"/><circle cx=\"17.5\" cy=\"17.5\" r=\"2.5\"/>","sunrise":"<path d=\"M12 3v6\"/><path d=\"M16 17a4 4 0 0 0-8 0\"/><path d=\"m19.07 9.93-1.41 1.41\"/><path d=\"M2 17h2\"/><path d=\"M20 17h2\"/><path d=\"M22 21H2\"/><path d=\"m4.93 9.93 1.41 1.41\"/><path d=\"m9 6 3-3 3 3\"/>","sunset":"<path d=\"M12 9V3\"/><path d=\"m15 6-3 3-3-3\"/><path d=\"M16 17a4 4 0 0 0-8 0\"/><path d=\"m19.07 9.93-1.41 1.41\"/><path d=\"M2 17h2\"/><path d=\"M20 17h2\"/><path d=\"M22 21H2\"/><path d=\"m4.93 9.93 1.41 1.41\"/>","package":"<path d=\"M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z\"/><path d=\"M12 22V12\"/><polyline points=\"3.29 7 12 12 20.71 7\"/><path d=\"m7.5 4.27 9 5.15\"/>","smartphone":"<rect x=\"6\" y=\"2\" width=\"12\" height=\"20\" rx=\"2\" ry=\"2\"/><path d=\"M12 18h.01\"/>","radio":"<path d=\"M16.247 7.761a6 6 0 0 1 0 8.478\"/><path d=\"M19.075 4.933a10 10 0 0 1 0 14.134\"/><path d=\"M4.925 19.067a10 10 0 0 1 0-14.134\"/><path d=\"M7.753 16.239a6 6 0 0 1 0-8.478\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/>","wheat":"<path d=\"M2 22 16 8\"/><path d=\"M3.47 12.53 5 11l1.53 1.53a3.5 3.5 0 0 1 0 4.94L5 19l-1.53-1.53a3.5 3.5 0 0 1 0-4.94\"/><path d=\"M7.47 8.53 9 7l1.53 1.53a3.5 3.5 0 0 1 0 4.94L9 15l-1.53-1.53a3.5 3.5 0 0 1 0-4.94\"/><path d=\"M11.47 4.53 13 3l1.53 1.53a3.5 3.5 0 0 1 0 4.94L13 11l-1.53-1.53a3.5 3.5 0 0 1 0-4.94\"/><path d=\"M20 2h2v2a4 4 0 0 1-4 4h-2V6a4 4 0 0 1 4-4\"/><path d=\"M11.47 17.47 13 19l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L5 19l1.53-1.53a3.5 3.5 0 0 1 4.94 0\"/><path d=\"M15.47 13.47 17 15l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L9 15l1.53-1.53a3.5 3.5 0 0 1 4.94 0\"/><path d=\"M19.47 9.47 21 11l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L13 11l1.53-1.53a3.5 3.5 0 0 1 4.94 0\"/>","egg":"<path d=\"M12 2C8 2 4 8 4 14a8 8 0 0 0 16 0c0-6-4-12-8-12\"/>","telescope":"<path d=\"m10.065 12.493-6.18 1.318a.934.934 0 0 1-1.108-.702l-.537-2.15a1.07 1.07 0 0 1 .691-1.265l13.504-4.44\"/><path d=\"m13.56 11.747 4.332-.924\"/><path d=\"m16 21-3.105-6.21\"/><path d=\"M16.485 5.94a2 2 0 0 1 1.455-2.425l1.09-.272a1 1 0 0 1 1.212.727l1.515 6.06a1 1 0 0 1-.727 1.213l-1.09.272a2 2 0 0 1-2.425-1.455z\"/><path d=\"m6.158 8.633 1.114 4.456\"/><path d=\"m8 21 3.105-6.21\"/><circle cx=\"12\" cy=\"13\" r=\"2\"/>","x":"<path d=\"M18 6 6 18\"/><path d=\"m6 6 12 12\"/>","list-checks":"<path d=\"M13 5h8\"/><path d=\"M13 12h8\"/><path d=\"M13 19h8\"/><path d=\"m3 17 2 2 4-4\"/><path d=\"m3 7 2 2 4-4\"/>","trophy":"<path d=\"M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2\"/><path d=\"M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2\"/><path d=\"M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3\"/><path d=\"M4 22h16\"/><path d=\"M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z\"/><path d=\"M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3\"/>","timer":"<line x1=\"10\" x2=\"14\" y1=\"2\" y2=\"2\"/><line x1=\"12\" x2=\"15\" y1=\"14\" y2=\"11\"/><circle cx=\"12\" cy=\"14\" r=\"8\"/>","fuel":"<path d=\"M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0v-6.998a2 2 0 0 0-.59-1.42L18 5\"/><path d=\"M14 21V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16\"/><path d=\"M2 21h13\"/><path d=\"M3 9h11\"/>","solar-panel":"<path d=\"M11 2h2\"/><path d=\"m14.28 14-4.56 8\"/><path d=\"m21 22-1.558-4H4.558\"/><path d=\"M3 10v2\"/><path d=\"M6.245 15.04A2 2 0 0 1 8 14h12a1 1 0 0 1 .864 1.505l-3.11 5.457A2 2 0 0 1 16 22H4a1 1 0 0 1-.863-1.506z\"/><path d=\"M7 2a4 4 0 0 1-4 4\"/><path d=\"m8.66 7.66 1.41 1.41\"/>","utility-pole":"<path d=\"M12 2v20\"/><path d=\"M2 5h20\"/><path d=\"M3 3v2\"/><path d=\"M7 3v2\"/><path d=\"M17 3v2\"/><path d=\"M21 3v2\"/><path d=\"m19 5-7 7-7-7\"/>","house-plug":"<path d=\"M10 12V8.964\"/><path d=\"M14 12V8.964\"/><path d=\"M15 12a1 1 0 0 1 1 1v2a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-2a1 1 0 0 1 1-1z\"/><path d=\"M8.5 21H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-2\"/>","heater":"<path d=\"M11 8c2-3-2-3 0-6\"/><path d=\"M15.5 8c2-3-2-3 0-6\"/><path d=\"M6 10h.01\"/><path d=\"M6 14h.01\"/><path d=\"M10 16v-4\"/><path d=\"M14 16v-4\"/><path d=\"M18 16v-4\"/><path d=\"M20 6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3\"/><path d=\"M5 20v2\"/><path d=\"M19 20v2\"/>","thermometer":"<path d=\"M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0\"/>","battery":"<path d=\"M22 14v-4\"/><rect x=\"2\" y=\"6\" width=\"16\" height=\"12\" rx=\"2\"/>","battery-medium":"<path d=\"M10 14v-4\"/><path d=\"M22 14v-4\"/><path d=\"M6 14v-4\"/><rect x=\"2\" y=\"6\" width=\"16\" height=\"12\" rx=\"2\"/>","plug-zap":"<path d=\"M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z\"/><path d=\"m2 22 3-3\"/><path d=\"M7.5 13.5 10 11\"/><path d=\"M10.5 16.5 13 14\"/><path d=\"m18 3-4 4h6l-4 4\"/>","leaf":"<path d=\"M11 20a10 10 0 0 0 10-10 25.9 25.9 0 0 0-1.04-7.281 1 1 0 0 0-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0 0 11 20\"/><path d=\"M2 21a5 5 0 0 1 2.911-4.544C7.613 15.212 8.351 15.24 11 13\"/>","droplets":"<path d=\"M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05\"/><path d=\"M12.56 6.6A11 11 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97\"/>","trending-down":"<path d=\"M16 17h6v-6\"/><path d=\"m22 17-8.5-8.5-5 5L2 7\"/>","shower-head":"<path d=\"m4 4 2.5 2.5\"/><path d=\"M13.5 6.5a4.95 4.95 0 0 0-7 7\"/><path d=\"M15 5 5 15\"/><path d=\"M14 17v.01\"/><path d=\"M10 16v.01\"/><path d=\"M13 13v.01\"/><path d=\"M16 10v.01\"/><path d=\"M11 20v.01\"/><path d=\"M17 14v.01\"/><path d=\"M20 11v.01\"/>","key-round":"<path d=\"M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z\"/><circle cx=\"16.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/>","mail":"<path d=\"m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7\"/><rect x=\"2\" y=\"4\" width=\"20\" height=\"16\" rx=\"2\"/>"};
if (!document.getElementById("ioniq-font")) document.head.insertAdjacentHTML("beforeend", `<style id="ioniq-font">@font-face{font-family:Inter;src:url(${BASE}vendor/inter.woff2) format("woff2");font-weight:100 900;font-display:swap}</style>`);

// ---------- Hilfen ----------
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const nf = (n, d = 0) => (n == null || n === "" || Number.isNaN(+n) ? "–" : (Math.round(n * 10 ** d) === 0 ? 0 : +n).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d }).replace("-", "−"));
const txt = (v) => (typeof v === "number" ? v.toLocaleString("de-DE", { maximumFractionDigits: 2 }) : v ?? "");
const small = (v) => esc(txt(v)).replace(/~([^~]+)~/g, "<small>$1</small>"); // ~km~ wird klein gesetzt
const isTpl = (s) => typeof s === "string" && /\{[{%]/.test(s);
const walk = (o, out = []) => { if (isTpl(o)) out.push(o); else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) if (k !== "tap" || isTpl(v)) walk(v, out); return out; };
const hm = (h) => { const m = Math.max(0, Math.round(h * 60)); return `${Math.floor(m / 60)}~h~ ${String(m % 60).padStart(2, "0")}~min~`; };
const col = (c) => ({ grey: "var(--t3)", text: "var(--t1)" })[c] || (c && /^[a-z]+$/.test(c) ? `var(--${c})` : c || "var(--blue)");
const icon = (n, cls = "") => n?.includes(":") ? `<ha-icon class="${cls}" icon="${esc(n)}"></ha-icon>` : `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ICONS.house}</svg>`;
const fire = (el, type, detail) => el.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
const midnight = (d = 0) => { const t = new Date(); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() + d); return t; };
const dayName = (t, long) => { const d = Math.round((new Date(t).setHours(0, 0, 0, 0) - midnight()) / 864e5); return d === 0 ? "Heute" : d === 1 ? "Morgen" : d > 1 && d < 7 ? new Date(t).toLocaleDateString("de-DE", { weekday: long ? "long" : "short" }) : new Date(t).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" }); };
const clock = (t) => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
// Kurzform für Tipp-Ziele: "/pfad", "https://…" oder eine Entität
const action = (a) => typeof a !== "string" ? { tap_action: a } : /^(https?|app|intent):/.test(a) ? { tap_action: { action: "url", url_path: a } } : a[0] === "/" ? { tap_action: { action: "navigate", navigation_path: a } } : { entity: a, tap_action: { action: "more-info" } };
const SKY = { "clear-night": ["moon", "purple"], cloudy: ["cloud", "grey"], fog: ["cloud-fog", "grey"], hail: ["cloud-hail", "teal"], lightning: ["cloud-lightning", "orange"], "lightning-rainy": ["cloud-lightning", "orange"], partlycloudy: ["cloud-sun", "orange"], pouring: ["cloud-rain-wind", "blue"], rainy: ["cloud-rain", "blue"], snowy: ["cloud-snow", "teal"], "snowy-rainy": ["cloud-snow", "teal"], sunny: ["sun", "orange"], windy: ["wind", "grey"], "windy-variant": ["wind", "grey"], exceptional: ["triangle-alert", "orange"] };
const sky = (c, night) => { const [i, f] = c === "partlycloudy" && night ? ["cloud-moon", "purple"] : c === "sunny" && night ? ["moon", "purple"] : SKY[c] || SKY.cloudy; return `<span style="color:${col(f)}">${icon(i)}</span>`; };

// ---------- Aussehen ----------
const SHEET = new CSSStyleSheet();
SHEET.replaceSync(`
:host{display:block;height:100%;--t1:var(--primary-text-color);--t3:var(--secondary-text-color);--surface:var(--ha-card-background,var(--card-background-color));--line:var(--ion-line,var(--divider-color));--accent:var(--primary-color);--on:var(--ion-blue,var(--primary-color));--r:var(--ha-card-border-radius,20px);--fill:var(--ion-fill,rgba(118,118,128,.2));--fill2:var(--ion-fill2,rgba(118,118,128,.36));--seg:var(--ion-seg,#636366);
--blue:var(--ion-blue,#409cff);--orange:var(--ion-orange,#ff9f0a);--teal:var(--ion-teal,#3fc1b5);--purple:var(--ion-purple,#c77df3);--pink:var(--ion-pink,#ff4d79);--green:var(--ion-green,#30d158);--red:var(--ion-red,#ff453a);--ok:var(--ion-ok,#30d158);--warn:var(--ion-warn,#ff9f0a);--glass:var(--ion-glass,rgba(38,38,40,.7));--edge:var(--ion-edge,rgba(255,255,255,.14));--shadow:var(--ion-shadow,0 8px 30px rgba(0,0,0,.5));
--num:ui-rounded,-apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif;font:400 1rem/1.4 -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif;color:var(--t1);-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}
:host([hidden]){display:none!important}
*{box-sizing:border-box}div.box{height:100%;transition:opacity .15s}div.box.wait{opacity:0}
button,input{font:inherit;color:inherit}button{border:0;background:none;padding:0;text-align:inherit;cursor:pointer;touch-action:manipulation}p,h1,h2,h3{margin:0}
h1{font-size:2.125rem;line-height:1.12;letter-spacing:-.022em;font-weight:700}h2{font-size:1.25rem;letter-spacing:-.014em;line-height:1.2;font-weight:700}h3{font-size:1rem;font-weight:600}
.top{display:flex;align-items:flex-end;gap:.75rem;padding:.6rem .1rem .3rem}.top>div{flex:1;min-width:0}.round{width:2.5rem;height:2.5rem;border-radius:50%;background:var(--surface);display:grid;place-items:center;color:var(--on);flex:none}.round svg,.round ha-icon{width:1.2rem;height:1.2rem;--mdc-icon-size:1.2rem}
.sub{color:var(--t3);font-size:.9375rem;margin-top:.3rem}.head{padding:.85rem .25rem 0;display:flex;align-items:center;justify-content:space-between;width:100%}.head svg{width:1rem;height:1rem;color:var(--t3)}
.card{background:var(--surface);border-radius:var(--r);padding:1rem;display:block;width:100%;height:100%;position:relative}
button.card{display:flex;flex-direction:column;justify-content:flex-start;align-items:stretch}button.card.hero{display:grid}button.card,.press{transition:transform .12s ease-out,opacity .12s}button.card:active,.press:active{transform:scale(.97);opacity:.85}
.cap{display:flex;align-items:center;gap:.4rem;font-weight:600;font-size:.9375rem}.cap svg,.cap ha-icon{width:1.15rem;height:1.15rem;flex:none;--mdc-icon-size:1.15rem}.cap .go{margin-left:auto;color:var(--t3);opacity:.7;display:flex}.cap .go svg{width:.9rem;height:.9rem}
.big{font:700 1.75rem/1.1 var(--num);letter-spacing:-.02em;margin-top:.55rem;font-variant-numeric:tabular-nums}.big small{font-size:.9375rem;font-weight:600;color:var(--t3);letter-spacing:0;margin-left:.15rem}
.big.word{font-size:1.25rem;line-height:1.3;letter-spacing:-.014em}
.note{color:var(--t3);font-size:.875rem;margin-top:.2rem}
.meter{height:.5rem;border-radius:1rem;background:var(--fill);overflow:hidden;margin:.8rem 0 .5rem;position:relative}.meter i{display:block;height:100%;border-radius:1rem}.meter u{position:absolute;top:0;bottom:0;width:2px;background:var(--t1)}
.hero{display:grid;grid-template-columns:auto 1fr;gap:1.1rem;align-items:center;padding:1.1rem}.ring{width:9.5rem;height:9.5rem;position:relative}.ring svg{width:100%;height:100%;transform:rotate(-90deg)}.ring circle{fill:none;stroke-width:11;stroke-linecap:round}.ring .bg{stroke:var(--fill)}
.ring b{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;text-align:center;font:700 2.5rem/1 var(--num);letter-spacing:-.03em}.ring b.long{font-size:1.75rem}.ring b small{font-size:.9rem;font-weight:600;letter-spacing:0;color:var(--t3)}.ring b span{font:500 .8125rem var(--num);color:var(--t3);letter-spacing:0;margin-top:.25rem}
.facts{display:grid;gap:.6rem}.facts div{display:grid}.facts strong{font:600 1.125rem/1.2 var(--num);font-variant-numeric:tabular-nums}.facts span{font-size:.8125rem;color:var(--t3)}.facts small{font-size:.8125rem;font-weight:600;color:var(--t3);margin-left:.1rem}
.warnbox{background:color-mix(in srgb,var(--warn) 16%,var(--surface));border-radius:var(--r);padding:.85rem 1rem;font-size:.9375rem;width:100%;display:block}.warnbox b{display:block}
.list{background:var(--surface);border-radius:var(--r);overflow:hidden}.row{display:flex;align-items:center;gap:.8rem;min-height:3.25rem;padding:.55rem 1rem;width:100%;position:relative}
.row+.row::before{content:"";position:absolute;left:1rem;right:0;top:0;border-top:.5px solid var(--line)}.row.icon+.row.icon::before{left:3.65rem}button.row:active{background:var(--fill)}
.row .tx{flex:1;min-width:0;overflow-wrap:anywhere}.row .tx small{display:block;color:var(--t3);font-size:.8125rem}.row .val{color:var(--t3);text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.row .val small{font-size:.8125rem;margin-left:.1rem}.row .go{color:var(--t3);opacity:.6;flex:none;display:flex}.row .go svg{width:.85rem;height:.85rem}
.ico{width:1.875rem;height:1.875rem;border-radius:.5rem;display:grid;place-items:center;color:#fff;flex:none}.ico svg,.ico ha-icon{width:1.15rem;height:1.15rem;--mdc-icon-size:1.15rem}
.bar{width:.25rem;align-self:stretch;margin:.2rem 0;border-radius:1rem;flex:none}
.btn{display:flex;align-items:center;justify-content:center;gap:.5rem;min-height:3.1rem;border-radius:1rem;font-weight:600;width:100%;background:var(--ion-btn,var(--surface));color:var(--on);padding:.5rem 1rem;transition:transform .12s ease-out,opacity .12s}.btn:active{transform:scale(.97);opacity:.8}.btn.main{background:var(--accent);color:#fff}.btn svg,.btn ha-icon{width:1.2rem;height:1.2rem;--mdc-icon-size:1.2rem}
.btns{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:.6rem}
.seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;background:var(--fill);border-radius:.75rem;padding:.15rem}.seg button{min-height:2.2rem;border-radius:.6rem;text-align:center;font-size:.9rem;font-weight:500;padding:0 .3rem}.seg button[aria-pressed=true]{background:var(--seg);box-shadow:0 1px 4px rgba(0,0,0,.12);font-weight:600}
.switch{width:3.2rem;height:2rem;border-radius:2rem;background:var(--fill2);position:relative;flex:none;transition:background .2s}.switch::after{content:"";position:absolute;width:1.7rem;height:1.7rem;top:.15rem;left:.15rem;border-radius:50%;background:#fff;box-shadow:0 2px 5px rgba(0,0,0,.25);transition:transform .25s cubic-bezier(.3,1.3,.6,1)}.switch[aria-checked=true]{background:var(--ok)}.switch[aria-checked=true]::after{transform:translateX(1.2rem)}
.row input{border:0;outline:0;background:none;flex:1;min-width:0;font-size:1rem;height:2.1rem;user-select:text;-webkit-user-select:text}.row input::placeholder{color:var(--t3)}.row input[type=time]{flex:none;background:var(--fill);border-radius:.6rem;padding:0 .6rem;color:var(--t1);color-scheme:var(--ion-scheme,dark)}
.tick{width:1.5rem;height:1.5rem;border-radius:50%;border:2px solid var(--fill2);flex:none}.tick.on{background:var(--ok);border-color:var(--ok)}
.chart{display:block;width:100%;margin-top:.7rem;touch-action:pan-y;overflow:visible}.chart text{font:500 11px var(--num);fill:var(--t3)}.chart .g{stroke:var(--line);stroke-width:.6}
.now{display:flex;align-items:center;gap:1rem;margin-top:.5rem}.now>.big{margin:0;font-size:2.75rem;letter-spacing:-.03em}.now>div:last-child{min-width:0}.now strong{font-weight:600;font-size:1.0625rem}.now .sym svg{width:3rem;height:3rem;stroke-width:1.6}
.hours{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;margin-top:.9rem;padding-top:.8rem;border-top:.5px solid var(--line)}.hours div{display:grid;justify-items:center;gap:.35rem;font-size:.8125rem;color:var(--t3)}.hours svg{width:1.35rem;height:1.35rem;display:block}.hours b{color:var(--t1);font:600 .9375rem var(--num)}
.days .row{display:grid;grid-template-columns:4.1rem 1.6rem 3.4rem 2.2rem 1fr 2.2rem;gap:.45rem;font-variant-numeric:tabular-nums}.days svg{width:1.4rem;height:1.4rem;display:block}.days .rain{color:var(--blue);font-size:.8125rem;font-weight:600}.days .lo{color:var(--t3);text-align:right}.days .hi{font-weight:600}.span{height:.3rem;border-radius:1rem;background:var(--fill);position:relative}.span i{position:absolute;top:0;bottom:0;border-radius:1rem;background:linear-gradient(90deg,#64d2ff,#7edc9f 50%,#ffb340)}
.sum{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:.4rem;margin-top:.7rem}.sum strong{display:block;font:700 1.375rem/1.15 var(--num);letter-spacing:-.02em;font-variant-numeric:tabular-nums}.sum strong small{font-size:.8125rem;font-weight:600;color:var(--t3);letter-spacing:0;margin-left:.1rem}.sum span{font-size:.8125rem;color:var(--t3)}
.play{display:flex;align-items:center;gap:.85rem}.play img{width:3.25rem;height:3.25rem;border-radius:.7rem;object-fit:cover;flex:none;background:var(--fill)}.play .tx{flex:1;min-width:0}.play .tx b,.play .tx small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}.play .tx small{color:var(--t3);font-size:.875rem;font-weight:400}.play button{width:2.6rem;height:2.6rem;display:grid;place-items:center;border-radius:50%;flex:none}.play button svg{width:1.35rem;height:1.35rem;fill:currentColor}.play button:active{background:var(--fill)}
nav{position:relative;display:flex;margin:0 auto;width:min(25rem,100%);padding:.3rem;border-radius:2rem;background:var(--glass);backdrop-filter:blur(24px) saturate(180%);-webkit-backdrop-filter:blur(24px) saturate(180%);box-shadow:var(--shadow),inset 0 0 0 .5px var(--edge)}nav button{flex:1;display:grid;justify-items:center;gap:.1rem;padding:.4rem 0 .35rem;font-size:.6875rem;font-weight:600;color:var(--ion-t2,var(--t1));border-radius:1.7rem}nav button svg,nav button ha-icon{width:1.45rem;height:1.45rem;--mdc-icon-size:1.45rem}nav button[aria-current=page]{color:var(--on);background:var(--fill)}
.topbar{display:flex;align-items:center;gap:2rem;padding:.1rem .35rem}.clk{display:flex;align-items:baseline;gap:1.1rem;touch-action:manipulation}.clk b{font:700 3.5rem/1 var(--num);letter-spacing:-.035em;font-variant-numeric:tabular-nums}.clk span{font-size:1.1875rem;font-weight:600;color:var(--t3)}
.wx{display:flex;align-items:center;gap:.8rem;margin-left:auto}.wx .sym svg{width:2.6rem;height:2.6rem;display:block}.wx>b{font:700 2.25rem/1 var(--num);letter-spacing:-.03em}.wx strong,.wx small{display:block}.wx strong{font-weight:600}.wx small{color:var(--t3);font-size:.875rem}
.fore{display:flex;gap:1.35rem;padding-left:1.6rem;border-left:.5px solid var(--line)}.fore div{display:grid;justify-items:center;gap:.15rem;font-size:.8125rem;color:var(--t3)}.fore svg{width:1.45rem;height:1.45rem;display:block}.fore b{font-weight:600;color:var(--t1);font-variant-numeric:tabular-nums;font-size:.9375rem}.fore b i{font-style:normal;font-weight:500;color:var(--t3);margin-left:.3rem}
.seg.lists{grid-auto-columns:auto;overflow-x:auto;scrollbar-width:none;margin-bottom:.6rem}.seg.lists button{white-space:nowrap;padding:0 .7rem}.seg.lists u{text-decoration:none;color:var(--t3);margin-left:.3rem;font-variant-numeric:tabular-nums}
.daycap{padding:.95rem .25rem .4rem;font-weight:600;font-size:.9375rem;color:var(--t3)}.daycap:first-child{padding-top:.1rem}.daycap b{color:var(--t1);font-weight:700;margin-right:.35rem}
.empty{color:var(--t3);padding:1rem}.fine{color:var(--t3);font-size:.8125rem;padding:.1rem .25rem 0}
.seg.solo button{min-height:2.35rem}.seg.rich button{padding:.4rem 0 .5rem;font-size:.8125rem}.seg.rich b{display:block;font:700 1.375rem/1.15 var(--num);letter-spacing:-.02em;font-variant-numeric:tabular-nums}.seg.rich{border-radius:1.15rem}.seg.rich button{border-radius:1rem}
.card.map{padding:0;overflow:hidden;isolation:isolate}.card.map>.gl{position:absolute;inset:0;background:var(--fill)}.card.map .foot{position:absolute;left:.6rem;right:.6rem;bottom:.6rem;background:var(--glass);backdrop-filter:blur(24px) saturate(180%);-webkit-backdrop-filter:blur(24px) saturate(180%);box-shadow:var(--shadow),inset 0 0 0 .5px var(--edge);border-radius:1rem;padding:.75rem .85rem;z-index:3}
.foot .hd{display:flex;align-items:center;gap:.75rem}.foot .hd>div{flex:1;min-width:0}.foot .hd b{display:block;font-weight:600}.foot .hd small{display:block;color:var(--ion-t2,var(--t1));font-size:.8125rem}.foot .goto{display:flex;align-items:center;gap:.35rem;background:var(--accent);color:#fff;font-weight:600;font-size:.9rem;border-radius:2rem;padding:.5rem .85rem;flex:none}.foot .goto svg{width:1rem;height:1rem}
.foot .vals{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:.4rem;margin-top:.6rem}.foot .vals strong{display:block;font:700 1.125rem/1.15 var(--num);font-variant-numeric:tabular-nums}.foot .vals span{font-size:.75rem;color:var(--ion-t2,var(--t1))}
.pin{position:relative;font:700 .8125rem/1 var(--num);font-variant-numeric:tabular-nums;color:var(--t1);background:var(--seg);border-radius:1rem;padding:.4rem .55rem;box-shadow:0 1px 5px rgba(0,0,0,.35);cursor:pointer;white-space:nowrap}.pin::after{content:"";position:absolute;left:50%;bottom:-.2rem;width:.5rem;height:.5rem;background:inherit;transform:translateX(-50%) rotate(45deg);border-radius:.1rem;z-index:-1}
.pin.best{background:var(--green);color:var(--ion-onfill,#fff)}.pin.sel{background:var(--accent);color:#fff}.pin.dot{padding:0;width:.8rem;height:.8rem;border:2px solid var(--surface);background:var(--t3)}.pin.dot.best{background:var(--green)}.pin.dot>span,.pin.dot::after{display:none}.pin.off{opacity:.55}
.me{width:1rem;height:1rem;border-radius:50%;background:var(--accent);border:2.5px solid #fff;box-shadow:0 0 0 .35rem color-mix(in srgb,var(--accent) 25%,transparent),0 1px 4px rgba(0,0,0,.4)}
.maplibregl-ctrl-attrib.maplibregl-compact{background:var(--glass)!important}.maplibregl-ctrl-attrib,.maplibregl-ctrl-attrib a{color:var(--t1)!important;font-size:.6875rem}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media(max-width:22rem){.hero{grid-template-columns:1fr;justify-items:center;text-align:center}}
@media(min-width:44rem){.days .row{grid-template-columns:7rem 1.6rem 4.5rem 2.6rem 1fr 2.6rem;gap:.8rem}}
@media(prefers-reduced-motion:reduce){*{transition-duration:.01ms!important}}
@media(prefers-reduced-transparency:reduce){.card.map .foot{background:var(--surface);backdrop-filter:none;-webkit-backdrop-filter:none}nav{background:var(--surface);backdrop-filter:none;-webkit-backdrop-filter:none}}`);

// ---------- Gerüst ----------
const CACHE = new Map(); // letzte Werte der Vorlagen, damit beim Seitenwechsel nichts flackert
class Card extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).adoptedStyleSheets = [SHEET];
    this.box = document.createElement("div"); this.box.className = "box"; this.shadowRoot.append(this.box);
    this.vals = new Map(); this.subs = new Map(); this.acts = []; this.connectedWhileHidden = true;
    this.box.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if (b) { e.stopPropagation(); this.acts[+b.dataset.a]?.(e); } });
    this.shadowRoot.addEventListener("focusout", () => this.late && this.draw());
  }
  setConfig(cfg) {
    if (!cfg || typeof cfg !== "object") throw new Error("Einstellungen fehlen");
    this.check?.(cfg); this.cfg = cfg; this.tpls = [...new Set(walk(cfg))];
    for (const [t, p] of this.subs) if (!this.tpls.includes(t)) { this.subs.delete(t); p.then((u) => u()).catch(() => {}); }
    this.html = null; this.sync(); if (this.on && this.ha) this.start?.(); this.draw();
  }
  set hass(h) {
    const old = this.ha; this.ha = h;
    if (!old) { this.sync(); if (this.on) this.start?.(); }
    if (!old || (this.watch?.() || []).some((id) => old.states[id] !== h.states[id])) this.draw();
  }
  get hass() { return this.ha; }
  connectedCallback() { this.on = true; this.sync(); if (this.ha && this.cfg) this.start?.(); this.draw(); }
  disconnectedCallback() { this.on = false; for (const p of this.subs.values()) p.then((u) => u()).catch(() => {}); this.subs.clear(); this.stop?.(); }
  sync() {
    if (!this.on || !this.ha || !this.cfg) return;
    for (const t of this.tpls) {
      if (this.subs.has(t)) continue;
      if (CACHE.has(t)) this.vals.set(t, CACHE.get(t));
      const p = this.ha.connection.subscribeMessage((m) => {
        if (!("result" in m)) { if (m.error && m.level !== "WARNING") console.warn("[Ioniq-Karte]", m.error, t); return; }
        if (this.vals.has(t) && JSON.stringify(this.vals.get(t)) === JSON.stringify(m.result)) return;
        this.vals.set(t, m.result); CACHE.set(t, m.result); this.draw();
      }, { type: "render_template", template: t, report_errors: true });
      p.catch((e) => { console.warn("[Ioniq-Karte]", e, t); this.vals.set(t, ""); this.draw(); });
      this.subs.set(t, p);
    }
  }
  v(x) { return isTpl(x) ? this.vals.get(x) : x; }
  yes(x) { const r = this.v(x); return !(r == null || r === "" || r === false || r === 0 || /^(false|none|off|0|no)$/i.test(String(r).trim())); }
  act(a) { if (isTpl(a)) a = this.v(a); if (a == null || a === "") return ""; const f = typeof a === "function" ? a : () => fire(this, "hass-action", { config: action(a), action: "tap" }); return `data-a="${this.acts.push(f) - 1}"`; }
  call(domain, service, data, entity_id) { return this.ha.callService(domain, service, data, entity_id ? { entity_id } : undefined); }
  draw() {
    if (this.queued) return; this.queued = true;
    queueMicrotask(() => {
      this.queued = false; if (!this.ha || !this.cfg) return;
      const typing = this.shadowRoot.activeElement?.matches("input") ? this.shadowRoot.activeElement : null;
      if (typing?.type === "time") { this.late = true; return; } this.late = false;
      const open = this.tpls.filter((t) => !this.vals.has(t)).length;
      if (open && !this.patience) this.patience = setTimeout(() => { this.patience = -1; this.draw(); }, 900);
      this.box.classList.toggle("wait", open > 0 && this.patience !== -1);
      const hide = (this.cfg.show !== undefined && !this.yes(this.cfg.show)) || !!this.gone?.();
      if (this.hidden !== hide) { this.hidden = hide; fire(this, "card-visibility-changed", { value: !hide }); }
      if (hide) return;
      this.acts = []; const html = this.view();
      if (html !== this.html) {
        const text = typing?.value, at = typing?.selectionStart; this.html = html; this.box.innerHTML = html;
        if (typing) { const i = this.box.querySelector("form input"); if (i) { i.value = text; i.focus({ preventScroll: true }); i.setSelectionRange(at, at); } } // Tastatur bleibt offen
      }
      this.after?.();
    });
  }
  getCardSize() { return 2; }
  getGridOptions() { return { columns: this.constructor.half ? 6 : 12, rows: "auto", min_columns: 3 }; }
}
const cap = (i, name, color, go) => `<div class="cap" style="color:${col(color)}">${i ? icon(i) : ""}<span>${esc(name)}</span>${go ? `<span class="go">${icon("chevron-right")}</span>` : ""}</div>`;
const tag = (el, cls, body, more = "") => `<${el ? "button" : "section"} class="${cls}" ${el} ${more}>${body}</${el ? "button" : "section"}>`;

// ---------- Titel und Zwischentitel ----------
class Title extends Card {
  start() { if (this.cfg.wall && !this.ha.user?.is_admin) { WALL.home = this.cfg.wall; WALL.base = "/" + this.cfg.wall.split("/")[1]; if (!WALL.free) for (const t of [0, 300, 1200]) setTimeout(() => WALL.base && kiosk(true), t); } } // Unterseite der Tafel, direkt geöffnet
  view() { const c = this.cfg; return c.small ? `<${c.tap ? "button" : "div"} class="head" ${this.act(c.tap)}><h2>${esc(txt(this.v(c.title)))}</h2>${c.tap ? icon("chevron-right") : ""}</${c.tap ? "button" : "div"}>`
    : `<div class="top"><div><h1>${esc(txt(this.v(c.title)))}</h1>${c.note ? `<p class="sub">${esc(txt(this.v(c.note)))}</p>` : ""}</div>${(c.buttons || []).map((b) => `<button class="round press" ${this.act(b.tap)} aria-label="${esc(b.name)}" title="${esc(b.name)}">${icon(b.icon)}</button>`).join("")}</div>`; }
}
// ---------- Ring mit drei Fakten ----------
class Hero extends Card {
  view() {
    const c = this.cfg, r = c.ring || {}, v = parseFloat(this.v(r.value)), max = parseFloat(this.v(r.max ?? 100)) || 100, len = 2 * Math.PI * 54, t = txt(this.v(r.text) ?? nf(v, r.digits || 0)), part = Number.isNaN(v) ? 0 : Math.min(1, Math.max(0, v / max));
    return tag(this.act(c.tap), "card hero", `<div class="ring" role="img" aria-label="${esc(String(t).replace(/~/g, " "))} ${esc(txt(this.v(r.label)))}"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="54"/>${part > 0.004 ? `<circle cx="60" cy="60" r="54" stroke="${col(this.v(r.color) || "ok")}" stroke-dasharray="${len}" stroke-dashoffset="${len * (1 - part)}"/>` : ""}</svg><b class="${String(t).replace(/~/g, "").length > 4 ? "long" : ""}"><div>${small(t)}</div><span>${esc(txt(this.v(r.label)))}</span></b></div>
    <div class="facts">${(c.facts || []).filter((f) => f.show === undefined || this.yes(f.show)).map((f) => `<div><strong>${small(this.v(f.value))}</strong><span>${esc(txt(this.v(f.label)))}</span></div>`).join("")}</div>`);
  }
}
// ---------- Kachel mit großer Zahl ----------
class Stat extends Card {
  static half = true;
  view() {
    const c = this.cfg, val = this.v(c.value), m = c.meter, unit = this.v(c.unit); let bar = "";
    if (m) { const x = parseFloat(this.v(m.value)), max = parseFloat(this.v(m.max ?? 100)) || 100, k = m.mark === undefined ? null : parseFloat(this.v(m.mark)); bar = `<div class="meter"><i style="width:${Math.min(100, Math.max(0, (x || 0) / max * 100))}%;background:${col(this.v(m.color) || c.color)}"></i>${k == null || Number.isNaN(k) ? "" : `<u style="left:${Math.min(100, k / max * 100)}%"></u>`}</div>`; }
    return tag(this.act(c.tap), "card", `${cap(this.v(c.icon), txt(this.v(c.name)), this.v(c.color), c.tap)}<div class="big ${c.word ? "word" : ""}">${typeof val === "number" && c.digits !== undefined ? nf(val, c.digits) : small(val)}${unit ? `<small>${esc(unit)}</small>` : ""}</div>${bar}${c.note !== undefined ? `<p class="note">${esc(txt(this.v(c.note)))}</p>` : ""}`);
  }
}
// ---------- Drei Zahlen nebeneinander ----------
class Trio extends Card {
  view() { const c = this.cfg; return tag(this.act(c.tap), "card", `${cap(c.icon, txt(this.v(c.name)), c.color, c.tap)}${c.title ? `<h3 style="margin-top:.55rem">${esc(txt(this.v(c.title)))}</h3>` : ""}<div class="sum">${c.items.filter((i) => i.show === undefined || this.yes(i.show)).map((i) => `<div><strong>${small(this.v(i.value))}</strong><span>${esc(txt(this.v(i.label)))}</span></div>`).join("")}</div>${c.note ? `<p class="note" style="margin-top:.6rem">${esc(txt(this.v(c.note)))}</p>` : ""}`); }
}
// ---------- Hinweis ----------
class Hint extends Card {
  view() { const c = this.cfg; return tag(this.act(c.tap), "warnbox", `<b>${esc(txt(this.v(c.title)))}</b>${esc(txt(this.v(c.note)))}`); }
}
// ---------- Kleingedrucktes ----------
class Text extends Card {
  view() { return `<p class="fine">${esc(txt(this.v(this.cfg.text)))}</p>`; }
}
// ---------- Knöpfe ----------
class Buttons extends Card {
  view() { return `<div class="btns">${this.cfg.buttons.filter((b) => b.show === undefined || this.yes(b.show)).map((b) => `<button class="btn ${b.main ? "main" : ""}" ${this.act(b.tap)}>${b.icon ? icon(b.icon) : ""}${esc(txt(this.v(b.name)))}</button>`).join("")}</div>`; }
}
// ---------- Liste, auch mit Schaltern und Uhrzeiten ----------
class List extends Card {
  rows() { const r = this.v(this.cfg.rows); return Array.isArray(r) ? r.filter((x) => x && (x.show === undefined || this.yes(x.show))) : []; }
  watch() { return this.rows().flatMap((r) => [r.toggle, r.time].filter(Boolean)); }
  view() {
    const rows = this.rows(); if (!rows.length) return `<div class="list"><p class="empty">${esc(this.cfg.empty || "Nichts da")}</p></div>`;
    return `<div class="list">${rows.map((r) => {
      const ic = r.icon ? `<span class="ico" style="background:${col(this.v(r.color) || "blue")}">${icon(this.v(r.icon))}</span>` : r.bar ? `<i class="bar" style="background:${col(r.bar)}"></i>` : "", tx = `<span class="tx">${esc(txt(this.v(r.name)))}${r.note !== undefined && this.v(r.note) ? `<small>${esc(txt(this.v(r.note)))}</small>` : ""}</span>`, cls = `row ${r.icon ? "icon" : ""}`;
      if (r.toggle) { const on = this.ha.states[r.toggle]?.state === "on"; return `<button class="${cls}" role="switch" aria-checked="${on}" ${this.act(() => this.call("homeassistant", "toggle", {}, r.toggle))}>${ic}${tx}<span class="switch" aria-checked="${on}"></span></button>`; }
      if (r.time) return `<label class="${cls}">${ic}${tx}<input type="time" data-time="${esc(r.time)}" value="${esc((this.ha.states[r.time]?.state || "").slice(0, 5))}"></label>`;
      return tag(this.act(r.tap), cls, `${ic}${tx}${r.value !== undefined ? `<span class="val">${small(this.v(r.value))}</span>` : ""}${r.tap ? `<span class="go">${icon("chevron-right")}</span>` : ""}`);
    }).join("")}</div>`;
  }
  after() { this.box.querySelectorAll("[data-time]").forEach((i) => { i.onchange = () => i.value && this.call("input_datetime", "set_datetime", { time: i.value + ":00" }, i.dataset.time); }); }
}
// ---------- Termine ----------
class Agenda extends Card {
  start() { this.stop(); this.load(); this.timer = setInterval(() => this.load(), 6e5); }
  stop() { clearInterval(this.timer); }
  async load() {
    const c = this.cfg, now = Date.now(), q = `?start=${new Date(now).toISOString()}&end=${new Date(now + (c.days || 14) * 864e5).toISOString()}`;
    const all = (await Promise.all(c.entities.map(async (x) => { const id = x.entity || x; try { return (await this.ha.callApi("GET", `calendars/${id}${q}`)).map((e) => ({ ...e, color: x.color, who: x.name, id })); } catch { return []; } }))).flat();
    const seen = new Map(), out = [];
    for (const e of all.map((e) => ({ name: e.summary, whole: !e.start.dateTime, at: new Date(e.start.dateTime || e.start.date + "T00:00:00"), end: new Date(e.end.dateTime || e.end.date + "T00:00:00"), color: e.color, id: e.id, who: e.who, where: e.location })).sort((a, b) => a.at - b.at || b.whole - a.whole)) {
      if (e.at < midnight() || (!e.whole && e.end < now)) continue; // laufende mehrtägige Einträge wie Urlaub weglassen
      const key = e.name + e.at.toDateString(), twin = seen.get(key); if (twin) { if (e.who && twin.who && !twin.who.split(", ").includes(e.who)) twin.who += ", " + e.who; continue; } seen.set(key, e); out.push(e);
    }
    this.events = out.slice(0, c.max || 4); this.draw();
  }
  gone() { return this.events && !this.events.length && this.cfg.hide_empty; }
  view() {
    if (!this.events) return `<div class="list"><p class="empty">Termine werden geholt</p></div>`;
    if (!this.events.length) return `<div class="list"><p class="empty">In den nächsten Tagen steht nichts an</p></div>`;
    const g = this.cfg.group, tap = this.cfg.tap === undefined ? "/calendar" : this.cfg.tap, row = (e) => tag(this.act(tap), "row", `<i class="bar" style="background:${col(e.color || "blue")}"></i><span class="tx">${esc(e.name)}${e.who || g && e.where ? `<small>${esc([e.who, g && e.where?.split(/[\n,]/)[0]].filter(Boolean).join(" · "))}</small>` : ""}</span><span class="val">${g ? (e.whole ? "ganztägig" : clock(e.at)) : dayName(e.at) + (e.whole ? "" : " " + clock(e.at))}</span>`);
    if (!g) return `<div class="list">${this.events.map(row).join("")}</div>`;
    const days = new Map(); for (const e of this.events) { const k = +new Date(e.at).setHours(0, 0, 0, 0); days.set(k, [...(days.get(k) || []), e]); }
    return [...days].map(([k, l]) => { const n = dayName(k, true), d = new Date(k).toLocaleDateString("de-DE", { day: "numeric", month: "long" }); return `<p class="daycap"><b>${/^\d/.test(n) || / \d/.test(n) ? new Date(k).toLocaleDateString("de-DE", { weekday: "long" }) : n}</b>${d}</p><div class="list">${l.map(row).join("")}</div>`; }).join("");
  }
}
// ---------- Einkaufsliste ----------
class Todo extends Card {
  get lists() { return this.cfg.lists || [{ entity: this.cfg.entity, name: this.cfg.name }]; }
  get id() { return this.pick || this.lists.find((l) => +this.ha.states[l.entity]?.state > 0)?.entity || this.lists[0].entity; }
  watch() { return this.cfg.lists ? this.lists.map((l) => l.entity) : []; }
  start() { this.stop(); const id = this.now = this.id; this.sub = this.ha.connection.subscribeMessage((m) => { this.items = m.items; this.draw(); }, { type: "todo/item/subscribe", entity_id: id }); this.sub.catch(() => { this.items = []; this.draw(); }); }
  stop() { this.sub?.then((u) => u()).catch(() => {}); this.sub = null; }
  view() {
    const open = (this.items || []).filter((i) => i.status === "needs_action"), id = this.now || this.id;
    return `${this.cfg.lists ? `<div class="seg lists">${this.lists.map((l) => `<button aria-pressed="${l.entity === id}" ${this.act(() => { this.pick = l.entity; this.items = null; this.start(); this.draw(); })}>${esc(l.name)}${+this.ha.states[l.entity]?.state > 0 ? `<u>${esc(this.ha.states[l.entity].state)}</u>` : ""}</button>`).join("")}</div>` : ""}<div class="list">${open.map((i) => `<button class="row" ${this.act((e) => { e.target.closest(".row").querySelector(".tick").classList.add("on"); setTimeout(() => this.call("todo", "update_item", { item: i.uid, status: "completed" }, id), 250); })}><span class="tick"></span><span class="tx">${esc(i.summary)}${i.description ? `<small>${esc(i.description)}</small>` : ""}</span></button>`).join("")}<form class="row"><input placeholder="Hinzufügen" aria-label="Zu ${esc(this.cfg.name || "Liste")} hinzufügen" enterkeyhint="done" autocomplete="off"></form></div>`;
  }
  after() { const f = this.box.querySelector("form"); if (f) f.onsubmit = (e) => { e.preventDefault(); const i = f.querySelector("input"), t = i.value.trim(); if (t) { i.value = ""; this.call("todo", "add_item", { item: t }, this.now || this.id); } }; }
}
// ---------- Wetter ----------
class Weather extends Card {
  watch() { return [this.cfg.entity, "sun.sun"]; }
  start() { this.stop(); this.size = new ResizeObserver(([e]) => { const n = Math.max(5, Math.min(12, Math.floor(e.contentRect.width / 58))); if (n !== this.n) { this.n = n; this.draw(); } }); this.size.observe(this); const type = this.constructor.kind; this.sub = this.ha.connection.subscribeMessage((m) => { this.fc = m.forecast || []; this.draw(); }, { type: "weather/subscribe_forecast", forecast_type: type, entity_id: this.cfg.entity }); this.sub.catch(() => { this.fc = []; this.draw(); }); }
  stop() { this.size?.disconnect(); this.sub?.then((u) => u()).catch(() => {}); this.sub = null; }
  night(t) { const s = this.ha.states["sun.sun"]?.attributes; if (!s) return false; const m = (x) => { const d = new Date(x); return d.getHours() * 60 + d.getMinutes(); }, x = m(t); return x < m(s.next_rising) || x > m(s.next_setting); }
}
class Now extends Weather {
  static kind = "hourly";
  summary() {
    let l = (this.fc || []).filter((f) => new Date(f.datetime) > Date.now() - 36e5 && new Date(f.datetime) < midnight(1)); if (l.length < 3) l = (this.fc || []).slice(0, 12); if (!l.length) return "";
    const wet = (f) => f.precipitation >= 0.2, h = (f) => new Date(f.datetime).getHours() + " Uhr", name = l.some((f) => wet(f) && /snow/.test(f.condition)) ? "Schnee" : "Regen", t = l.map((f) => f.temperature);
    const next = wet(l[0]) ? l.find((f) => !wet(f)) : l.find(wet), what = wet(l[0]) ? (next ? `${name} bis ${h(next)}` : `${name} bis in die Nacht`) : next ? `${name} ab ${h(next)}` : "Bleibt trocken";
    return `${what}, ${nf(Math.min(...t))} bis ${nf(Math.max(...t))}°`;
  }
  view() {
    const c = this.cfg, s = this.ha.states[c.entity], own = parseFloat(this.v(c.temp)); if (!s) return `<section class="card"><p class="note">Kein Wetter</p></section>`;
    const step = c.step || 1, list = (this.fc || []).filter((f) => new Date(f.datetime) > Date.now() - 36e5).filter((_, i) => i % step === 0).slice(0, this.n || 6);
    return tag(this.act(c.tap), "card", `${c.name === false ? "" : cap("cloud-sun", c.name || "Wetter", "blue", c.tap)}<div class="now"><span class="sym">${sky(s.state, this.night(Date.now()))}</span><div class="big">${nf(Number.isNaN(own) ? s.attributes.temperature : own)}°</div><div><strong>${esc(this.ha.formatEntityState?.(s) || s.state)}</strong><p class="note" style="margin:0">${esc(c.note === undefined ? this.summary() : txt(this.v(c.note)))}</p></div></div>
    ${list.length ? `<div class="hours">${list.map((f, i) => `<div>${i ? new Date(f.datetime).getHours() + " Uhr" : "Jetzt"}${sky(f.condition, this.night(f.datetime))}<b>${nf(f.temperature)}°</b></div>`).join("")}</div>` : ""}`);
  }
}
class Days extends Weather {
  static kind = "daily";
  view() {
    const l = (this.fc || []).filter((f) => new Date(f.datetime) >= midnight()).slice(0, this.cfg.days || 6); if (!l.length) return `<div class="list"><p class="empty">Keine Vorhersage</p></div>`;
    const lo = Math.min(...l.map((f) => f.templow ?? f.temperature)), hi = Math.max(...l.map((f) => f.temperature)), w = Math.max(1, hi - lo);
    return `<div class="list days">${l.map((f) => { const a = f.templow ?? f.temperature; return `<div class="row"><span>${dayName(f.datetime)}</span>${sky(f.condition)}<span class="rain">${f.precipitation >= 0.2 ? nf(f.precipitation, 1) + " mm" : ""}</span><span class="lo">${nf(a)}°</span><span class="span"><i style="left:${(a - lo) / w * 100}%;right:${(hi - f.temperature) / w * 100}%"></i></span><span class="hi">${nf(f.temperature)}°</span></div>`; }).join("")}</div>`;
  }
}
// ---------- Verlauf mit Umschalter ----------
class Chart extends Card {
  check(c) { if (!c.tabs?.length) throw new Error("tabs fehlt"); }
  start() { this.stop(); this.size = new ResizeObserver(() => this.paint()); this.size.observe(this.box); this.load(); this.timer = setInterval(() => this.load(), 3e5); }
  stop() { clearInterval(this.timer); this.size?.disconnect(); }
  get tabs() { return this.cfg.tabs.map((t) => (isTpl(t.entity) ? { ...t, entity: this.v(t.entity), src: t } : t)).filter((t) => t.entity); }
  get tab() { return this.tabs[this.i || 0] || this.tabs[0] || { days: 14 }; }
  gone() { return this.cfg.tabs.every((t) => isTpl(t.entity) && this.vals.has(t.entity) && !this.v(t.entity)); }
  async load() {
    // "last" nimmt je Tag den letzten Wert, passend für Schlaf und Puls, die sich erst morgens ändern
    const t = this.tab, key = t.entity; if (!key) return; this.seen = key; const day = !t.hours, last = t.stat === "last", stat = last ? "mean" : t.stat || "mean", period = last || t.hours > 48 ? "hour" : day ? "day" : "5minute", from = day ? midnight(1 - (t.days || 14)) : new Date(Date.now() - t.hours * 36e5);
    try {
      const r = await this.ha.callWS({ type: "recorder/statistics_during_period", start_time: from.toISOString(), statistic_ids: [key], period, types: [stat] });
      let p = (r[key] || []).map((x) => ({ t: x.start, y: x[stat] })).filter((x) => x.y != null);
      if (day) { const by = new Map(p.map((x) => [new Date(x.t).toDateString(), x.y])); p = Array.from({ length: t.days || 14 }, (_, i) => { const d = midnight(i + 1 - (t.days || 14)); return { t: +d, y: by.get(d.toDateString()) ?? null }; }); if (stat === "change") { const s = this.ha.states[key]; if (s && !Number.isNaN(+s.state)) p[p.length - 1].y = +s.state; } }
      if (this.tab.entity === key) { this.pts = p; this.sel = null; this.draw(); }
    } catch (e) { this.pts = []; this.draw(); console.warn("[Ioniq-Karte]", e); }
  }
  fmt(y) { const t = this.tab; return y == null ? "–" : t.format === "dur" ? hm(y) : `${nf(y, t.digits || 0)}${t.unit ? `~${t.unit}~` : ""}`; }
  view() {
    const tabs = this.tabs, t = tabs[this.i || 0] || tabs[0];
    return `<section class="card">${this.cfg.name ? cap(this.cfg.icon, this.cfg.name, this.cfg.color) : ""}${tabs.length > 1 ? `<div class="seg" ${this.cfg.name ? 'style="margin-top:.8rem"' : ""}>${tabs.map((x, i) => `<button aria-pressed="${x === t}" ${this.act(() => { this.i = i; this.pts = null; this.sel = null; this.draw(); this.load(); })}>${esc(x.name)}</button>`).join("")}</div>` : ""}<div class="big" id="v" style="margin-top:.9rem">&nbsp;</div><p class="note" id="n">&nbsp;</p><svg class="chart" height="${this.cfg.height || 150}"></svg></section>`;
  }
  after() { if (this.on && this.tab.entity && this.tab.entity !== this.seen) this.load(); this.paint(); }
  head() {
    const t = this.tab, p = (this.pts || []).filter((x) => x.y != null), s = this.sel == null ? null : this.pts[this.sel], $ = (q) => this.shadowRoot.querySelector(q); if (!$("#v")) return;
    const full = !t.hours && t.stat === "change" && p.length > 1 ? p.slice(0, -1) : p, avg = full.length ? full.reduce((a, x) => a + x.y, 0) / full.length : null, only = !t.hours && p.length === 1 ? p[0] : null;
    $("#v").innerHTML = s ? small(this.fmt(s.y)) : small(this.fmt(avg));
    $("#n").textContent = s ? (t.hours ? `${dayName(s.t)}, ${clock(s.t)} Uhr` : new Date(s.t).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })) : !this.pts ? "" : !p.length ? "Noch keine Werte" : only ? dayName(only.t) : t.hours ? `Schnitt in ${t.hours} Stunden` : `Schnitt in ${t.days || 14} Tagen${t.goal ? `, Ziel ${t.format === "dur" ? t.goal + " h" : nf(t.goal)}` : ""}`;
  }
  paint() {
    const svg = this.shadowRoot.querySelector(".chart"); if (!svg) return; this.head(); if (this.cfg.fill) { const k = svg.parentNode, free = this.clientHeight - (svg.getBoundingClientRect().top - k.getBoundingClientRect().top) / (parseFloat(getComputedStyle(this).getPropertyValue("--z")) || 1) - 16, h = Math.max(70, Math.floor(free)); if (Math.abs(h - svg.getAttribute("height")) > 1) svg.setAttribute("height", h); }
    const t = this.tab, P = this.pts || [], ys = P.map((x) => x.y).filter((y) => y != null), W = svg.clientWidth, H = +svg.getAttribute("height"); if (!W) return; svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.style.height = ys.length ? "" : "0"; if (!ys.length) { svg.innerHTML = ""; return; }
    const bar = (t.style || "bar") === "bar", R = 34, B = 20, T = 6, top = Math.max(...ys, t.goal || 0), low = Math.min(...ys), nice = (x) => { const e = t.format === "dur" ? 1 : 10 ** Math.floor(Math.log10(x)); return (t.format === "dur" ? [2, 4, 6, 8, 10, 12, 16, 24] : [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10]).find((k) => x / e <= k) * e || x; };
    let y0 = 0, y1 = t.max ?? nice(top || 1); if (!bar && t.max === undefined) { const pad = Math.max((top - low) * 0.15, t.pad ?? Math.max(Math.abs(top) * 0.03, 0.5)), st = nice((top - low + 2 * pad) / 2); y0 = Math.max(0, Math.floor((low - pad) / st) * st); y1 = y0 + 2 * st; if (y1 < top) { y1 = y0 + 3 * st; } }
    const n = P.length, x = (i) => (bar ? (i + 0.5) / n : n < 2 ? 0.5 : i / (n - 1)) * (W - R), y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B), color = col(t.color), lab = (v) => t.format === "dur" ? nf(v, v % 1 ? 1 : 0) + " h" : v >= 1e4 ? nf(v / 1e3) + "k" : nf(v, t.pad ? t.digits : v % 1 ? 1 : 0);
    let s = [y0, (y0 + y1) / 2, y1].map((v) => `<line class="g" x1="0" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${W}" y="${y(v) + 4}" text-anchor="end">${lab(v)}</text>`).join("");
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - R) / 62)))), first = (n - 1) % every;
    P.forEach((p, i) => { if ((i - first) % every) return; const l = t.hours ? (P[n - 1].t - P[0].t < 288e5 ? clock(p.t) : new Date(p.t).getHours() + " Uhr") : new Date(p.t).toLocaleDateString("de-DE", every > 1 || W / n < 34 ? { day: "numeric", month: "numeric" } : { weekday: "short" }), px = x(i); s += `<text x="${Math.min(W - R - 12, Math.max(12, px))}" y="${H - 3}" text-anchor="middle">${l}</text>`; });
    if (t.goal) s += `<line x1="0" x2="${W - R}" y1="${y(t.goal)}" y2="${y(t.goal)}" stroke="${color}" stroke-width="1" stroke-dasharray="3 4" opacity=".7"/>`;
    if (bar) { const bw = Math.min(26, (W - R) / n * 0.62); P.forEach((p, i) => { if (p.y == null) return; const h = Math.max(2, y(0) - y(Math.min(p.y, y1))); s += `<rect x="${x(i) - bw / 2}" y="${y(0) - h}" width="${bw}" height="${h}" rx="${Math.min(bw / 2, 5)}" fill="${color}" opacity="${this.sel == null || this.sel === i ? 1 : 0.35}"/>`; }); }
    else { const g = "g" + Math.random().toString(36).slice(2, 7), seg = []; let cur = []; P.forEach((p, i) => { if (p.y == null) { if (cur.length) seg.push(cur); cur = []; } else cur.push([x(i), y(p.y)]); }); if (cur.length) seg.push(cur);
      s += `<defs><linearGradient id="${g}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>`;
      for (const q of seg) { const d = q.map((a) => a.map((k) => k.toFixed(1)).join(",")).join(" "); s += `<polygon points="${q[0][0]},${y(y0)} ${d} ${q.at(-1)[0]},${y(y0)}" fill="url(#${g})"/><polyline points="${d}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`; }
      if (this.sel != null && P[this.sel]?.y != null) s += `<line x1="${x(this.sel)}" x2="${x(this.sel)}" y1="${T}" y2="${H - B}" stroke="var(--t3)" stroke-width="1"/><circle cx="${x(this.sel)}" cy="${y(P[this.sel].y)}" r="4.5" fill="${color}" stroke="var(--surface)" stroke-width="2"/>`; }
    svg.innerHTML = s;
    const pick = (e) => { const b = svg.getBoundingClientRect(), k = (e.clientX - b.left) * (W / b.width) / (W - R), i = Math.min(n - 1, Math.max(0, bar ? Math.floor(k * n) : Math.round(k * (n - 1)))); if (i !== this.sel) { this.sel = i; this.paint(); } }, off = () => { if (this.sel != null) { this.sel = null; this.paint(); } };
    svg.onpointerdown = pick; svg.onpointermove = (e) => (e.pointerType === "mouse" || e.buttons) && pick(e); svg.onpointerleave = off; svg.onpointercancel = off;
  }
}
// ---------- Auswahl, gehört zu einem Dropdown-Helfer ----------
class Pick extends Card {
  check(c) { if (!c.entity) throw new Error("entity fehlt"); }
  watch() { return [this.cfg.entity]; }
  view() { const s = this.ha.states[this.cfg.entity], w = this.cfg.values; return `<div class="seg solo ${w ? "rich" : ""}">${(s?.attributes.options || []).map((o) => `<button aria-pressed="${o === s.state}" ${this.act(() => this.call("input_select", "select_option", { option: o }, this.cfg.entity))}>${esc(o)}${w?.[o] ? `<b>${small(this.v(w[o]))}</b>` : ""}</button>`).join("")}</div>`; }
}
// ---------- Karte mit beschrifteten Nadeln ----------
let GL; const GLCSS = new CSSStyleSheet();
const loadGL = () => (GL ||= Promise.all([import(BASE + "vendor/maplibre-gl.mjs"), fetch(BASE + "vendor/maplibre-gl.css").then((r) => r.text()).then((t) => GLCSS.replaceSync(t))]).then(([m]) => m).catch((e) => { GL = null; throw e; }));
class Pins extends Card {
  constructor() { super(); this.shadowRoot.adoptedStyleSheets = [GLCSS, SHEET]; this.marks = new Map(); }
  check(c) { if (!c.pins) throw new Error("pins fehlt"); }
  watch() { return [this.cfg.me].filter(Boolean); }
  stop() { this.map?.remove(); this.map = this.making = this.style = null; this.marks.clear(); this.meMark = null; this.fitted = this.touched = false; }
  get list() { const p = this.v(this.cfg.pins); return Array.isArray(p) ? p.filter((x) => Number.isFinite(x?.lat) && Number.isFinite(x?.lon)) : []; }
  get dark() { return !!this.ha.themes?.darkMode; }
  gone() { return !!this.cfg.hide_empty && !this.list.length; }
  view() { return `<section class="card map" style="height:${this.cfg.height === "fill" ? "100%" : (this.cfg.height || 360) + "px"}"><div class="gl"></div><div class="slot"></div></section>`; }
  after() { this.make(); this.place(); this.foot(); }
  async look() {
    const d = this.dark, plain = { version: 8, sources: { land: { type: "geojson", data: BASE + "vendor/basemap.json" } }, layers: [{ id: "sea", type: "background", paint: { "background-color": d ? "#0b1a26" : "#BFDDF2" } }, { id: "land", type: "fill", source: "land", paint: { "fill-color": d ? "#1b1f23" : "#EEF1EA" } }, { id: "edge", type: "line", source: "land", paint: { "line-color": d ? "#39424a" : "#B9C2B4", "line-width": 1 } }] };
    return fetch(`https://tiles.openfreemap.org/styles/${d ? "dark" : "liberty"}`, { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : plain)).catch(() => plain);
  }
  async make() {
    if (this.map) { if (this.style !== this.dark) { this.style = this.dark; this.map.setStyle(await this.look()); } return; }
    if (this.making || !this.on) return; this.making = true;
    try {
      const lib = await loadGL(), style = await this.look(), el = this.box.querySelector(".gl"); if (!this.on || !el) { this.making = null; return; }
      this.lib = lib; this.style = this.dark; const c = this.list[0] || this.where() || { lat: 51.2, lon: 10.4 };
      this.map = new lib.Map({ container: el, style, center: [c.lon, c.lat], zoom: 10, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false });
      this.map.addControl(new lib.AttributionControl({ compact: true, customAttribution: this.cfg.credit }), "top-right"); this.map.touchZoomRotate.disableRotation();
      const shut = () => { const a = el.querySelector(".maplibregl-ctrl-attrib"); a?.classList.remove("maplibregl-compact-show"); a?.removeAttribute("open"); }; shut(); this.map.once("load", shut);
      this.map.on("move", () => { this.tick ||= requestAnimationFrame(() => { this.tick = 0; this.crowd(); }); });
      for (const e of ["dragstart", "zoomstart"]) this.map.on(e, (x) => { if (x.originalEvent) this.touched = true; });
      this.map.on("resize", () => { if (!this.touched) { this.fitted = false; clearTimeout(this.later); this.later = setTimeout(() => this.place(), 120); } });
      this.map.on("click", () => { if (this.sel) { this.sel = null; this.place(); this.foot(); } });
      this.place();
    } catch (e) { console.warn("[Ioniq-Karte]", e); const el = this.box.querySelector(".gl"); if (el) el.innerHTML = `<p class="empty">Karte nicht verfügbar</p>`; }
  }
  where() { const a = this.ha.states[this.cfg.me]?.attributes; return a?.latitude == null ? null : { lat: a.latitude, lon: a.longitude }; }
  key(p) { return `${p.lat},${p.lon}`; }
  place() {
    const m = this.map; if (!m) return; const seen = new Set();
    for (const p of this.list) {
      const k = this.key(p); if (seen.has(k)) continue; seen.add(k); let x = this.marks.get(k);
      if (!x) {
        const e = document.createElement("div"); e.innerHTML = "<div class=pin role=button tabindex=0><span></span></div>"; const b = e.firstChild;
        const hit = (ev) => { ev.stopPropagation(); this.sel = this.sel === k ? null : k; this.place(); this.foot(); }; b.addEventListener("click", hit); b.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); hit(ev); } });
        x = { b, mark: new this.lib.Marker({ element: e, anchor: "bottom", offset: [0, -4] }).setLngLat([p.lon, p.lat]).addTo(m) }; this.marks.set(k, x);
      }
      x.p = p; x.b.firstChild.textContent = txt(p.text); x.b.setAttribute("aria-label", `${p.name || ""} ${txt(p.text)}`); x.b.classList.toggle("best", !!p.best); x.b.classList.toggle("off", !!p.off); x.b.classList.toggle("sel", this.sel === k);
    }
    for (const [k, x] of this.marks) if (!seen.has(k)) { x.mark.remove(); this.marks.delete(k); }
    if (this.sel && !seen.has(this.sel)) this.sel = null;
    const me = this.where();
    if (me) { if (!this.meMark) { const e = document.createElement("div"); e.innerHTML = "<div class=me></div>"; this.meMark = new this.lib.Marker({ element: e }).setLngLat([me.lon, me.lat]).addTo(m); } else this.meMark.setLngLat([me.lon, me.lat]); }
    if (!this.fitted && seen.size) {
      this.fitted = true; const l = [...this.list].sort((a, b) => (a.km ?? 0) - (b.km ?? 0)).slice(0, this.cfg.focus || 10).concat(this.list.filter((p) => p.rank < 3), me && this.list.some((p) => (p.km ?? 99) < 30) ? [me] : []);
      const b = l.reduce((a, p) => [Math.min(a[0], p.lon), Math.min(a[1], p.lat), Math.max(a[2], p.lon), Math.max(a[3], p.lat)], [180, 90, -180, -90]);
      m.fitBounds(b, { padding: { top: 56, bottom: 40, left: 44, right: 44 }, maxZoom: 13, animate: false });
    }
    this.crowd();
  }
  crowd() { // Überlappen sich Nadeln, bleibt die günstigste lesbar, der Rest wird zum Punkt
    if (!this.map) return; const used = [], rank = (x) => (this.sel === this.key(x.p) ? -1e9 : 0) + (x.p.best ? -1e6 : 0) + (x.p.rank ?? 0);
    for (const x of [...this.marks.values()].sort((a, b) => rank(a) - rank(b))) {
      const q = this.map.project([x.p.lon, x.p.lat]), w = 10 + txt(x.p.text).length * 8.4, r = [q.x - w / 2, q.y - 34, q.x + w / 2, q.y], hit = used.some((u) => r[0] < u[2] + 3 && r[2] > u[0] - 3 && r[1] < u[3] + 2 && r[3] > u[1] - 2);
      x.b.classList.toggle("dot", hit); x.b.parentNode.style.zIndex = hit ? 0 : this.sel === this.key(x.p) ? 3 : x.p.best ? 2 : 1; if (!hit) used.push(r);
    }
  }
  foot() {
    const s = this.box.querySelector(".slot"); if (!s) return; const p = this.sel && this.list.find((x) => this.key(x) === this.sel);
    s.innerHTML = !p ? "" : `<div class="foot"><div class="hd"><div><b>${esc(p.name)}</b><small>${esc(p.note)}</small></div>${p.tap ? `<button class="goto press" ${this.act(p.tap)}>${icon("navigation")}Route</button>` : ""}</div>${p.values?.length ? `<div class="vals">${p.values.map((v) => `<div><strong>${esc(v.value)}</strong><span>${esc(v.label)}</span></div>`).join("")}</div>` : ""}</div>`;
  }
}
// ---------- Musik ----------
class Player extends Card {
  watch() { return [this.cfg.entity]; }
  get s() { return this.ha.states[this.cfg.entity]; }
  gone() { return !["playing", "paused"].includes(this.s?.state) || !this.s.attributes.media_title; }
  view() {
    const a = this.s.attributes, id = this.cfg.entity, on = this.s.state === "playing", f = (s) => () => this.call("media_player", s, {}, id);
    return `<section class="card" style="padding:.75rem"><div class="play">${a.entity_picture ? `<img src="${esc(this.ha.hassUrl(a.entity_picture))}" alt="">` : ""}<div class="tx" ${this.act(id)}><b>${esc(a.media_title)}</b><small>${esc(a.media_artist || "")}</small></div><button ${this.act(f("media_previous_track"))} aria-label="Zurück">${icon("skip-back")}</button><button ${this.act(f(on ? "media_pause" : "media_play"))} aria-label="${on ? "Pause" : "Abspielen"}">${icon(on ? "pause" : "play")}</button><button ${this.act(f("media_next_track"))} aria-label="Weiter">${icon("skip-forward")}</button></div></section>`;
  }
}
// ---------- Kopf der Tafel: Uhr und Wetter ----------
class Top extends Weather {
  static kind = "daily";
  start() {
    super.start(); clearInterval(this.tic); this.tic = setInterval(() => this.draw(), 5e3);
    this.sub2 = this.ha.connection.subscribeMessage((m) => { this.hours = m.forecast || []; this.draw(); }, { type: "weather/subscribe_forecast", forecast_type: "hourly", entity_id: this.cfg.entity }); this.sub2.catch(() => {});
  }
  stop() { super.stop(); clearInterval(this.tic); this.sub2?.then((u) => u()).catch(() => {}); this.sub2 = null; }
  view() {
    const c = this.cfg, s = this.ha.states[c.entity], own = parseFloat(this.v(c.temp)), n = new Date(), l = (this.fc || []).filter((f) => new Date(f.datetime) >= midnight(1)).slice(0, c.days || 4);
    return `<div class="topbar"><div class="clk"><b>${clock(n)}</b><span>${n.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}</span></div>${s ? tag(this.act(c.tap), "wx press", `<span class="sym">${sky(s.state, this.night(Date.now()))}</span><b>${nf(Number.isNaN(own) ? s.attributes.temperature : own)}°</b><span><strong>${esc(this.ha.formatEntityState?.(s) || s.state)}</strong><small>${esc(Now.prototype.summary.call({ fc: this.hours }))}</small></span>`) : ""}
    ${l.length ? `<div class="fore">${l.map((f) => `<div><span>${new Date(f.datetime).toLocaleDateString("de-DE", { weekday: "short" })}</span>${sky(f.condition)}<b>${nf(f.temperature)}°${f.templow == null ? "" : `<i>${nf(f.templow)}°</i>`}</b></div>`).join("")}</div>` : ""}</div>`;
  }
  after() { // langes Drücken auf die Uhr holt die Leisten von Home Assistant zurück
    const k = this.box.querySelector(".clk"); if (!k) return; let t; k.onpointerdown = () => { t = setTimeout(() => dispatchEvent(new CustomEvent("ioniq-unlock")), 1200); }; k.onpointerup = k.onpointerleave = k.onpointercancel = () => clearTimeout(t); k.oncontextmenu = (e) => e.preventDefault();
  }
}
// ---------- Tafel für ein Tablet an der Wand: füllt den Bildschirm, ohne Leisten ----------
const make = async (c) => { if (c.type?.startsWith("custom:ioniq-")) { const e = document.createElement(c.type.slice(7)); e.setConfig(c); return e; } return (await window.loadCardHelpers()).createCardElement(c); };
const WALL = { base: "", home: "", last: Date.now(), free: false }; // gilt für die ganze Seite, auch auf den Unterseiten der Tafel
const kiosk = (on) => { // die Seitenleiste blendet Home Assistant selbst aus, die Kopfzeile nicht
  dispatchEvent(new CustomEvent("hass-kiosk-mode", { detail: { enable: on } }));
  const root = ["home-assistant-main", "ha-panel-lovelace", "hui-root"].reduce((e, t) => e?.shadowRoot?.querySelector(t), document.querySelector("home-assistant"))?.shadowRoot; if (!root) return;
  let s = root.getElementById("ioniq-wall"); if (on && !s) { s = document.createElement("style"); s.id = "ioniq-wall"; s.textContent = ".header{display:none!important}hui-view-container{padding-top:0!important}#view,.edit-mode #view{min-height:100dvh!important;padding-top:0!important}"; root.append(s); } else if (!on) s?.remove();
};
const leaveWall = () => { if (WALL.base && !location.pathname.startsWith(WALL.base)) { kiosk(false); WALL.base = ""; } };
addEventListener("pointerdown", () => { WALL.last = Date.now(); }, { passive: true, capture: true });
addEventListener("ioniq-unlock", () => { WALL.free = !WALL.free; kiosk(!WALL.free); });
addEventListener("location-changed", () => setTimeout(leaveWall, 50)); addEventListener("popstate", () => setTimeout(leaveWall, 50));
setInterval(() => { // nach drei Minuten ohne Berührung zurück zur Übersicht
  if (!WALL.base || WALL.free || document.hidden || Date.now() - WALL.last < 18e4 || location.pathname === WALL.home || !location.pathname.startsWith(WALL.base)) return;
  history.pushState(null, "", WALL.home); dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
}, 15e3);
class Board extends HTMLElement {
  constructor() {
    super(); this.attachShadow({ mode: "open" }).innerHTML = `<style>:host{display:block}.b{--ha-card-border-radius:1.15rem;box-sizing:border-box;height:var(--h,100dvh);padding:1rem 1.1rem 1.1rem;display:flex;flex-direction:column;gap:.9rem;overflow:hidden;background:var(--primary-background-color);transform-origin:0 0}
    .cols{flex:1;min-height:0;display:grid;gap:1rem}.col{display:flex;flex-direction:column;gap:.65rem;min-width:0;min-height:0;overflow-y:auto;scrollbar-width:none;border-radius:1.15rem}.col>*{flex:none;height:auto}.col>.upto{flex:0 1 auto;overflow-y:auto;scrollbar-width:none;border-radius:1.15rem}.col>.grow{height:auto;flex:1 1 0;min-height:var(--min,9rem);overflow-y:auto;scrollbar-width:none;border-radius:1.15rem}.pair{display:flex;gap:.65rem}.pair>*{flex:1 1 0;min-width:0}
    .night{position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity 1.2s;z-index:9}.night.on{opacity:.75}
    @media(max-width:56rem){.col>.upto{max-height:none!important}.b{height:auto;overflow:visible}.cols{grid-template-columns:1fr!important}.col{overflow:visible}.col>.grow{flex:none}}</style><div class="b"><div class="tops"></div><div class="cols"></div></div><div class="night"></div>`;
    this.kids = [];
  }
  setConfig(cfg) { if (!Array.isArray(cfg.columns)) throw new Error("columns fehlt"); this.cfg = cfg; this.build(); }
  async build() {
    const turn = this.turn = (this.turn || 0) + 1, $ = (q) => this.shadowRoot.querySelector(q), kids = [], put = async (box, c) => {
      if (Array.isArray(c)) { const d = document.createElement("div"); d.className = "pair"; for (const x of c) await put(d, x); box.append(d); return; }
      const { grow, min, upto, ...rest } = c, e = await make(rest); if (grow) { e.classList.add("grow"); if (min) e.style.setProperty("--min", min); } if (upto) { e.classList.add("upto"); e.style.maxHeight = upto; } kids.push(e); box.append(e);
    }, tops = document.createElement("div"), cols = document.createElement("div");
    tops.className = "tops"; tops.style.cssText = "display:grid;gap:.6rem"; cols.className = "cols"; cols.style.gridTemplateColumns = this.cfg.columns.map((c) => `minmax(0,${c.width || 1}fr)`).join(" ");
    for (const c of this.cfg.top || []) await put(tops, c);
    for (const c of this.cfg.columns) { const d = document.createElement("div"); d.className = "col"; for (const x of c.cards) await put(d, x); cols.append(d); }
    if (turn !== this.turn) return; this.kids = kids; $(".tops").replaceWith(tops); $(".cols").replaceWith(cols); if (this.ha) for (const k of kids) k.hass = this.ha; this.fit();
  }
  set hass(h) { const first = !this.ha; this.ha = h; for (const k of this.kids) k.hass = h; if (first && this.isConnected) this.mount(); }
  get wall() { return this.cfg.kiosk === true || this.cfg.kiosk !== false && this.ha && !this.ha.user?.is_admin; }
  connectedCallback() { if (this.ha) this.mount(); this.fits = () => this.fit(); addEventListener("resize", this.fits); this.fit(); }
  disconnectedCallback() { removeEventListener("resize", this.fits); clearInterval(this.dusk); document.removeEventListener("visibilitychange", this.wake); this.lock?.then((l) => l?.release()).catch(() => {}); this.lock = null; setTimeout(leaveWall, 50); }
  mount() {
    if (!this.wall) return;
    WALL.home = location.pathname; WALL.base = "/" + location.pathname.split("/")[1]; if (!WALL.free) kiosk(true);
    this.wake = () => { if (!document.hidden && this.cfg.awake !== false && navigator.wakeLock) this.lock = navigator.wakeLock.request("screen").catch(() => null); }; this.wake(); document.addEventListener("visibilitychange", this.wake);
    clearInterval(this.dusk); const [a, b] = this.cfg.night || [23, 6], n = this.shadowRoot.querySelector(".night"), dim = () => { const h = new Date().getHours(); n.classList.toggle("on", (a > b ? h >= a || h < b : h >= a && h < b) && Date.now() - WALL.last > 6e4); }; dim(); this.dusk = setInterval(dim, 5e3); this.onpointerdown = () => n.classList.remove("on");
    for (const t of [60, 400, 1500]) setTimeout(() => this.fit(), t);
  }
  fit() { // genau so hoch wie der sichtbare Rest, Schrift passend zur Größe des Bildschirms
    const b = this.shadowRoot.querySelector(".b"); if (!b || !this.isConnected) return; const top = Math.max(0, this.getBoundingClientRect().top), w = innerWidth, h = innerHeight - top; if (w < 896) { b.style.zoom = ""; b.style.removeProperty("--h"); return; }
    const z = Math.min(1.7, Math.max(0.68, Math.min(w / 1280, h / 780))); b.style.zoom = z; b.style.setProperty("--z", z); b.style.setProperty("--h", h / z + "px");
  }
  getCardSize() { return 12; }
}
// ---------- Leiste unten, nur auf schmalen Geräten ----------
class Tabs extends Card {
  start() { this.stop(); this.go = () => this.draw(); addEventListener("location-changed", this.go); addEventListener("popstate", this.go); this.mq = matchMedia("(min-width:870px)"); this.mq.onchange = this.go; }
  stop() { if (this.go) { removeEventListener("location-changed", this.go); removeEventListener("popstate", this.go); } if (this.mq) this.mq.onchange = null; }
  gone() { return this.mq?.matches && !this.cfg.always; }
  view() { const p = location.pathname; return `<nav aria-label="Bereiche">${this.cfg.items.map((i) => `<button ${this.act(i.path)} ${p.startsWith(i.match || i.path) ? 'aria-current="page"' : ""}>${icon(i.icon)}<span>${esc(i.name)}</span></button>`).join("")}</nav>`; }
}

const ALL = { title: [Title, "Titel"], hero: [Hero, "Ring mit Fakten"], stat: [Stat, "Große Zahl"], trio: [Trio, "Drei Zahlen"], hint: [Hint, "Hinweis"], text: [Text, "Kleingedrucktes"], buttons: [Buttons, "Knöpfe"], list: [List, "Liste"], agenda: [Agenda, "Termine"], todo: [Todo, "Aufgabenliste"], now: [Now, "Wetter jetzt"], days: [Days, "Wetter nächste Tage"], chart: [Chart, "Verlauf"], pick: [Pick, "Auswahl"], map: [Pins, "Karte mit Nadeln"], player: [Player, "Musik"], tabs: [Tabs, "Leiste unten"], top: [Top, "Uhr und Wetter"], board: [Board, "Tafel fürs Tablet"] };
window.customCards ||= [];
for (const [k, [cls, name]] of Object.entries(ALL)) { if (!customElements.get("ioniq-" + k)) { customElements.define("ioniq-" + k, cls); window.customCards.push({ type: "ioniq-" + k, name: "Ioniq: " + name, description: "Karte im Stil der Ioniq-App", preview: false }); } }
