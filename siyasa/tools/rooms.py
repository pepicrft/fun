"""What each space of the excavated quarter was, and how high its floor stood.

Uses and house numbers follow Navarro Palazón and Jiménez Castillo, "Estudio sobre once casas
andalusíes de Siyâsa". Floor levels follow the sections in its figure 15 and the drops the text
gives between patio, street and stable, relative to the crossing of the two streets (0 m).
Levels the study does not state are interpolated from the neighbouring spaces.

Positions are in units of 34 mm from a corner 35 m west and 32 m north of the origin.
kind: patio, salon, alcoba, cocina, letrina, establo, sala, portico, tinajero (flat floors),
zaguan (stairs or a ramp between its neighbours), calle (street), corral (open yard).
"""

ROOMS = [
    # house 8
    (8, "patio", 330, 370, 2.2), (8, "portico", 440, 250, 2.2), (8, "salon", 180, 310, 2.5), (8, "cocina", 350, 180, 2.5),
    (8, "sala", 160, 430, 2.4), (8, "sala", 215, 500, 2.2), (8, "sala", 252, 466, 2.2), (8, "establo", 330, 505, 1.3), (8, "zaguan", 455, 450, None),
    (8, "sala", 287, 262, 2.5),
    # house 7
    (7, "salon", 365, 575, 2.6), (7, "alcoba", 258, 572, 2.6), (7, "letrina", 484, 560, 2.6), (7, "patio", 420, 680, 2.6),
    (7, "portico", 497, 680, 2.6), (7, "establo", 305, 690, 1.7), (7, "zaguan", 338, 760, None),
    # house 6
    (6, "salon", 740, 470, -0.1), (6, "alcoba", 620, 480, -0.1), (6, "patio", 760, 590, -0.3), (6, "sala", 630, 600, -0.2),
    (6, "sala", 650, 720, -0.2), (6, "tinajero", 715, 715, -0.3), (6, "portico", 780, 700, -0.3), (6, "cocina", 880, 620, -0.3),
    (6, "letrina", 872, 465, -0.3), (6, "sala", 868, 520, -0.3), (6, "establo", 985, 650, -0.6), (6, "sala", 985, 560, -0.6),
    (6, "sala", 1076, 550, -0.6), (6, "sala", 925, 520, -0.3),
    # house 5, eastern core (50, because it had its own patio and roof)
    (50, "portico", 1120, 620, -1.4), (50, "patio", 1140, 760, -2.0), (50, "sala", 1055, 775, -2.0), (50, "zaguan", 1040, 705, None),
    (50, "portico", 1150, 850, -2.0), (50, "sala", 1160, 925, -2.0), (50, "letrina", 1240, 700, -1.7),
    # house 5, main core
    (5, "zaguan", 1010, 830, None), (5, "sala", 1030, 920, -1.9), (5, "letrina", 1062, 972, -1.8), (5, "salon", 820, 840, -1.6),
    (5, "alcoba", 700, 850, -1.6), (5, "alcoba", 945, 805, -1.6), (5, "patio", 860, 950, -1.9), (5, "cocina", 745, 985, -1.9),
    (5, "sala", 968, 885, -1.9), (5, "sala", 1000, 980, -1.9), (5, "zaguan", 640, 900, None), (5, "establo", 690, 1080, -2.6),
    # house 9
    (9, "salon", 460, 895, -2.1), (9, "patio", 460, 1050, -2.3), (9, "sala", 580, 970, -2.3), (9, "cocina", 605, 1090, -2.3),
    (9, "sala", 510, 1160, -2.4), (9, "zaguan", 345, 1192, None),
    # house 18
    (18, "salon", 240, 930, -2.6), (18, "patio", 310, 1060, -2.8), (18, "portico", 236, 1060, -2.8),
    # house 15
    (15, "salon", 450, 1220, -5.1), (15, "patio", 505, 1295, -5.4), (15, "sala", 600, 1200, -5.3), (15, "sala", 598, 1272, -5.4), (15, "cocina", 398, 1330, -5.5),
    # unexcavated plot south of house 15, shown as a yard
    (0, "corral", 640, 1430, -7.0), (0, "corral", 712, 1520, -7.3), (11, "sala", 712, 1400, -6.6), (11, "zaguan", 745, 1445, None),
    # house 11
    (11, "establo", 680, 1220, -5.9), (11, "cocina", 770, 1170, -5.4), (11, "patio", 765, 1238, -5.6), (11, "zaguan", 775, 1300, None),
    (11, "sala", 832, 1335, -6.0), (11, "letrina", 822, 1280, -5.6),
    # house 10
    (10, "salon", 920, 1060, -4.9), (10, "alcoba", 1042, 1040, -4.8), (10, "sala", 822, 1080, -4.9), (10, "patio", 960, 1165, -5.2),
    (10, "cocina", 880, 1200, -5.3), (10, "portico", 970, 1250, -5.3), (10, "sala", 960, 1330, -5.9), (10, "zaguan", 1042, 1305, None), (10, "letrina", 893, 1335, -5.5),
    # house 12
    (12, "sala", 1098, 1065, -5.4), (12, "patio", 1155, 1070, -5.5), (12, "cocina", 1222, 1040, -5.4), (12, "zaguan", 1075, 1150, None),
    # house 14
    (14, "cocina", 1185, 1150, -6.5), (14, "patio", 1190, 1230, -6.8), (14, "portico", 1262, 1210, -6.8), (14, "zaguan", 1130, 1200, None),
    # house 4
    (4, "salon", 1390, 800, -3.7), (4, "alcoba", 1265, 800, -3.6), (4, "patio", 1400, 930, -4.4), (4, "cocina", 1280, 960, -4.4),
    (4, "sala", 1510, 880, -4.4), (4, "letrina", 1520, 780, -4.0), (4, "sala", 1572, 772, -4.0), (4, "sala", 1650, 780, -4.0),
    (4, "sala", 1510, 838, -4.2), (4, "zaguan", 1515, 985, None), (4, "establo", 1370, 1045, -5.6), (4, "zaguan", 1530, 1130, None),
    # house 1
    (1, "salon", 1720, 870, -4.4), (1, "alcoba", 1575, 882, -4.3), (1, "patio", 1715, 990, -5.0), (1, "portico", 1640, 985, -5.0),
    (1, "sala", 1585, 985, -5.0), (1, "cocina", 1850, 950, -5.1), (1, "letrina", 1788, 1062, -5.2), (1, "establo", 1690, 1115, -6.7),
    (1, "zaguan", 1580, 1080, None),
    # house 3
    (3, "cocina", 1440, 1110, -6.4), (3, "patio", 1425, 1200, -6.6), (3, "salon", 1320, 1170, -6.5), (3, "sala", 1497, 1190, -6.6),
    (3, "establo", 1445, 1315, -8.5), (3, "zaguan", 1500, 1235, None),
    # house 16
    (16, "salon", 1265, 1335, -7.8), (16, "establo", 1360, 1300, -7.9), (16, "sala", 1366, 1382, -7.9), (16, "patio", 1310, 1415, -8.1),
    (16, "portico", 1240, 1400, -8.1), (16, "zaguan", 1415, 1405, None),
    # house 17
    (17, "sala", 870, 1440, -7.5), (17, "patio", 905, 1510, -7.6), (17, "sala", 965, 1490, -7.5), (17, "letrina", 858, 1515, -7.6),
    # house 13
    (13, "sala", 1040, 1400, -7.4), (13, "patio", 1060, 1455, -7.7), (13, "cocina", 1130, 1445, -7.6), (13, "sala", 1140, 1490, -7.7), (13, "sala", 1075, 1500, -7.7),
    # house 2
    (2, "salon", 1710, 1190, -8.2), (2, "patio", 1775, 1280, -8.5), (2, "sala", 1680, 1262, -8.5), (2, "cocina", 1700, 1370, -8.6), (2, "letrina", 1770, 1345, -8.6),
    # streets and dead-end alleys
    (0, "calle", 495, 110, 0.5), (0, "calle", 530, 450, 0.1), (0, "calle", 555, 700, 0.0), (0, "calle", 600, 795, 0.0), (0, "calle", 480, 795, 0.3),
    (0, "calle", 350, 840, 0.7), (0, "calle", 720, 775, -0.2), (0, "calle", 980, 735, -0.6),
    (0, "calle", 120, 985, -2.0), (0, "calle", 170, 1080, -2.7), (0, "calle", 225, 1190, -3.6), (0, "calle", 310, 1310, -5.0), (0, "calle", 400, 1440, -6.2),
    (0, "calle", 520, 1450, -6.9), (0, "calle", 560, 1600, -7.5), (0, "calle", 720, 1620, -8.0), (0, "calle", 900, 1610, -8.1), (0, "calle", 1150, 1575, -8.5), (0, "calle", 1350, 1515, -8.8),
    (0, "calle", 1500, 1465, -8.9), (0, "calle", 1600, 1390, -8.7), (0, "calle", 1590, 1235, -8.1),
    (0, "calle", 810, 1450, -7.2), (0, "calle", 818, 1550, -7.8),
    (0, "calle", 1115, 1290, -6.9), (0, "calle", 1165, 1390, -7.5), (0, "calle", 1225, 1500, -8.3),
]

# Openings that the dig or the cliff left without a wall, closed here (same units, wall thickness in metres).
CLOSE = [
    ((186, 520), (222, 565), .45), ((238, 215), (275, 185), .45), ((1835, 1312), (1848, 1340), .45), ((205, 585), (240, 640), .3),
    ((556, 1330), (690, 1560), .3), ((1450, 1405), (1500, 1352), .4), ((205, 1060), (215, 1085), .0),
]

# House 7 flew rooms over the two streets beside it. Outline in metres, headroom.
COVERED = [(7, [(-18.6, -15), (-14.4, -15), (-13.8, -9.5), (-18, -9.5)], 2.75), (7, [(-24.2, -6.6), (-19, -6.9), (-19, -1.5), (-24.2, -1.5)], 2.75)]

# The main street, which the drawing shades but does not outline, in pixels of px() in plan.py.
STREET = [(50, 980), (120, 1100), (185, 1250), (270, 1370), (400, 1530), (545, 1665), (700, 1670), (880, 1650), (1110, 1610), (1220, 1585), (1480, 1480),
          (1645, 1415), (1560, 1180), (1480, 1290), (1200, 1480), (900, 1530), (640, 1570), (400, 1430), (250, 1260), (110, 950)]

# Spaces behind pillars that are too open for the automatic split. House, kind, outline in metres.
SPLIT = [(8, "portico", [(-21.15, -28.5), (-19.25, -28.5), (-18.4, -18.5), (-19.85, -18.75), (-21.4, -24), (-20.25, -24.25), (-20.1, -25.6)]),
         (7, "portico", [(-18.1, -11), (-17, -11), (-16.75, -6), (-17.6, -6)]),
         (10, "portico", [(-3.75, 9.75), (1.0, 8.75), (1.25, 11.25), (-1.5, 11.75), (-4, 10.75)])]

COVERED_KINDS = {"salon", "alcoba", "cocina", "letrina", "establo", "sala", "portico", "tinajero", "zaguan"}
