"""Curated DepEd Lucena City Division reference data, stations, and personnel roster."""
from datetime import date
from decimal import Decimal

from core.models import Role

DEFAULT_PASSWORD = "password123"

# Salary Standardization Law (SSL V 4th Tranche / DepEd Plantilla Step 1 rates)
SALARY_GRADES = [
    (6, Decimal("17553.00"), "Administrative Aide VI"),
    (8, Decimal("19744.00"), "Administrative Assistant II"),
    (11, Decimal("28512.00"), "Teacher I / Registrar I / Administrative Officer II"),
    (12, Decimal("30898.00"), "Teacher II"),
    (13, Decimal("33575.00"), "Teacher III"),
    (14, Decimal("36619.00"), "SPED Teacher I / Head Teacher I"),
    (15, Decimal("39672.00"), "Head Teacher II"),
    (16, Decimal("43030.00"), "Head Teacher III"),
    (18, Decimal("50601.00"), "Master Teacher I / Accountant III / Information Technology Officer I"),
    (19, Decimal("55614.00"), "Master Teacher II / School Principal I / Administrative Officer V"),
    (20, Decimal("62100.00"), "School Principal II"),
    (21, Decimal("68918.00"), "School Principal III"),
    (22, Decimal("76903.00"), "School Principal IV"),
    (26, Decimal("124792.00"), "Schools Division Superintendent"),
]

# GeoJSON polygon boundaries for DepEd Lucena City offices/schools (from GEOJSON/*.geojson)
SDO_BOUNDARY_GEOJSON = {
    "type": "Polygon",
    "coordinates": [[[121.6049341, 13.9345935], [121.6049317, 13.9343694], [121.6050542, 13.9343681], [121.6050567, 13.9345922], [121.6049341, 13.9345935]]],
}
LCNHS_BOUNDARY_GEOJSON = {
    "type": "Polygon",
    "coordinates": [[[121.6279557, 13.9467396], [121.6282774, 13.9468346], [121.6279489, 13.9477691], [121.6271844, 13.9474073], [121.6274886, 13.9466027], [121.6273599, 13.946479], [121.6272209, 13.9463338], [121.6274498, 13.9460389], [121.6280507, 13.9462191], [121.6279874, 13.9466321], [121.6279557, 13.9467396]]],
}
GGNHS_BOUNDARY_GEOJSON = {
    "type": "Polygon",
    "coordinates": [[[121.6083475, 13.9600469], [121.6086512, 13.9591385], [121.6090109, 13.9593693], [121.6090042, 13.9601398], [121.6089515, 13.960125], [121.6088425, 13.9602239], [121.6083475, 13.9600469]]],
}
WEST1_BOUNDARY_GEOJSON = {
    "type": "Polygon",
    "coordinates": [[[121.6056263, 13.9354598], [121.6049343, 13.935466], [121.6049235, 13.9343418], [121.6056873, 13.9343349], [121.6056981, 13.9354591], [121.6056263, 13.9354598]]],
}
SOUTH1_BOUNDARY_GEOJSON = {
    "type": "Polygon",
    "coordinates": [[[121.6073146, 13.9182283], [121.6081649, 13.9178117], [121.6084767, 13.9183467], [121.6076043, 13.9187223], [121.6073146, 13.9182283]]],
}
EAST1_BOUNDARY_GEOJSON = {
    "type": "Polygon",
    "coordinates": [[[121.6175634, 13.9338095], [121.6176787, 13.9331248], [121.6179389, 13.9331534], [121.6185209, 13.9330259], [121.6186631, 13.9333174], [121.6183734, 13.9335908], [121.6183627, 13.9338563], [121.6181186, 13.9338719], [121.6179898, 13.9339891], [121.6175634, 13.9338095]]],
}

# Verified OpenStreetMap building coordinates in Lucena City, Quezon (4301)
SCHOOLS = [
    {
        "key": "sdo",
        "tag": "SDO",
        "name": "Schools Division Office - Lucena City",
        "latitude": Decimal("13.934481"),
        "longitude": Decimal("121.604994"),
        "radius_meters": 200,
        "boundary_geojson": SDO_BOUNDARY_GEOJSON,
    },
    {
        "key": "lcnhs",
        "tag": "LCNHS",
        "name": "Lucena City National High School",
        "latitude": Decimal("13.946904"),
        "longitude": Decimal("121.627731"),
        "radius_meters": 200,
        "boundary_geojson": LCNHS_BOUNDARY_GEOJSON,
    },
    {
        "key": "ggnhs",
        "tag": "GGNHS",
        "name": "Gulang-Gulang National High School",
        "latitude": Decimal("13.959681"),
        "longitude": Decimal("121.608679"),
        "radius_meters": 200,
        "boundary_geojson": GGNHS_BOUNDARY_GEOJSON,
    },
    {
        "key": "west1",
        "tag": "LWES1",
        "name": "Lucena West I Elementary School",
        "latitude": Decimal("13.934900"),
        "longitude": Decimal("121.605311"),
        "radius_meters": 150,
        "boundary_geojson": WEST1_BOUNDARY_GEOJSON,
    },
    {
        "key": "south1",
        "tag": "LSES1",
        "name": "Lucena South I Elementary School",
        "latitude": Decimal("13.918267"),
        "longitude": Decimal("121.607896"),
        "radius_meters": 150,
        "boundary_geojson": SOUTH1_BOUNDARY_GEOJSON,
    },
    {
        "key": "east1",
        "tag": "LEES1",
        "name": "Lucena East I Elementary School",
        "latitude": Decimal("13.933508"),
        "longitude": Decimal("121.618113"),
        "radius_meters": 150,
        "boundary_geojson": EAST1_BOUNDARY_GEOJSON,
    },
]

LUCENA_ADDRESSES = [
    "Purok Maligaya, Brgy. Ibabang Dupay, Lucena City, Quezon 4301",
    "Zaballero Subd., Brgy. Gulang-Gulang, Lucena City, Quezon 4301",
    "M.L. Tagarao St., Brgy. Ilayang Iyam, Lucena City, Quezon 4301",
    "Cotta Road, Brgy. Cotta, Lucena City, Quezon 4301",
    "Lanzones St., Brgy. Market View, Lucena City, Quezon 4301",
    "University Site, Brgy. Ibabang Dupay, Lucena City, Quezon 4301",
    "Pleasantville Subd., Brgy. Ilayang Iyam, Lucena City, Quezon 4301",
    "Purok Bagong Silang, Brgy. Isabang, Lucena City, Quezon 4301",
    "Calmar Homes, Brgy. Kanlurang Mayao, Lucena City, Quezon 4301",
    "Don Queblar St., Brgy. 8 (Poblacion), Lucena City, Quezon 4301",
    "Purok Pagkakaisa, Brgy. Bocohan, Lucena City, Quezon 4301",
    "Red-V Compound, Brgy. Ibabang Dupay, Lucena City, Quezon 4301",
]

QUEZON_BIRTHPLACES = [
    "Lucena City, Quezon",
    "Tayabas City, Quezon",
    "Sariaya, Quezon",
    "Pagbilao, Quezon",
    "Candelaria, Quezon",
    "Tiaong, Quezon",
    "Atimonan, Quezon",
]

# 35 curated active staff: every person has matching school level, department, degree, and supervisor.
# Tuple schema:
# (username, first, middle, last, sex, civil_status, dob, date_hired, role, school_key,
#  position, sg, department, supervisor_username, degree_course, college_name, grad_degree, extra_flags)
ACTIVE_PERSONNEL = [
    # --- Schools Division Office - Lucena City (7) ---
    (
        "admin", "Christian Paul", "Mendoza", "Villanueva", "Male", "Married",
        date(1988, 4, 14), date(2016, 6, 1), "", "sdo",
        "Information Technology Officer I", 18, "ICT Unit", "superintendent",
        "Bachelor of Science in Information Technology", "Southern Luzon State University",
        "Master in Information Technology", {"is_staff": True, "is_superuser": True},
    ),
    (
        "superintendent", "Susan", "Alvarez", "Perez", "Female", "Married",
        date(1971, 9, 22), date(2004, 5, 17), Role.SUPERINTENDENT, "sdo",
        "Schools Division Superintendent", 26, "Office of the Schools Division Superintendent", None,
        "Bachelor of Secondary Education Major in English", "Philippine Normal University",
        "Doctor of Education in Educational Management", {"is_staff": True},
    ),
    (
        "hr_lucena", "Helen", "Santos", "Ramos", "Female", "Married",
        date(1979, 2, 11), date(2009, 7, 1), Role.HR, "sdo",
        "Administrative Officer V (HRMO)", 19, "Personnel Section", "superintendent",
        "Bachelor of Science in Psychology", "Manuel S. Enverga University Foundation",
        "Master in Public Administration", {"is_staff": True},
    ),
    (
        "accountant", "Arthur", "Dizon", "Valenzuela", "Male", "Married",
        date(1982, 11, 5), date(2012, 3, 15), Role.ACCOUNTANT, "sdo",
        "Accountant III", 18, "Accounting Section", "superintendent",
        "Bachelor of Science in Accountancy", "Manuel S. Enverga University Foundation",
        "Master in Business Administration", {"is_staff": True, "eligibility": "CPA"},
    ),
    (
        "roberto.navarro", "Roberto", "Castillo", "Navarro", "Male", "Married",
        date(1985, 7, 19), date(2015, 8, 3), Role.NON_TEACHING, "sdo",
        "Administrative Officer II", 11, "Supply and Property Unit", "hr_lucena",
        "Bachelor of Science in Business Administration", "Manuel S. Enverga University Foundation",
        None, {},
    ),
    (
        "jocelyn.dimaculangan", "Jocelyn", "Ocampo", "Dimaculangan", "Female", "Married",
        date(1989, 1, 28), date(2017, 1, 16), Role.NON_TEACHING, "sdo",
        "Administrative Assistant II", 8, "Records Section", "hr_lucena",
        "Bachelor of Science in Office Administration", "Southern Luzon State University",
        None, {"leave_duty": "records"},
    ),
    (
        "marco.evangelista", "Marco", "Luna", "Evangelista", "Male", "Single",
        date(1996, 10, 9), date(2021, 9, 1), Role.NON_TEACHING, "sdo",
        "Administrative Aide VI", 6, "General Services Unit", "hr_lucena",
        "Bachelor of Science in Public Administration", "Sacred Heart College of Lucena",
        None, {"eligibility": "Subprofessional"},
    ),

    # --- Lucena City National High School (7) ---
    (
        "principal_lcnhs", "Eduardo", "Luna", "Santos", "Male", "Married",
        date(1974, 6, 18), date(2005, 6, 6), Role.PRINCIPAL, "lcnhs",
        "School Principal III", 21, "School Administration", "superintendent",
        "Bachelor of Secondary Education Major in Mathematics", "Philippine Normal University",
        "Master of Arts in Education Major in Educational Administration", {},
    ),
    (
        "maria.santos", "Maria", "Tolentino", "Santos", "Female", "Single",
        date(1997, 3, 12), date(2021, 8, 16), Role.TEACHING, "lcnhs",
        "Teacher I", 11, "Junior High School - English Department", "principal_lcnhs",
        "Bachelor of Secondary Education Major in English", "Southern Luzon State University",
        None, {},
    ),
    (
        "marites.cruz", "Marites", "Tolentino", "Cruz", "Female", "Married",
        date(1986, 5, 24), date(2013, 6, 3), Role.TEACHING, "lcnhs",
        "Teacher III", 13, "Senior High School - STEM Strand", "principal_lcnhs",
        "Bachelor of Secondary Education Major in Biological Science", "Southern Luzon State University",
        "Master of Arts in Education Major in Science Teaching", {},
    ),
    (
        "paolo.mendoza", "Paolo", "Bautista", "Mendoza", "Male", "Married",
        date(1991, 8, 30), date(2017, 6, 5), Role.TEACHING, "lcnhs",
        "Teacher II", 12, "Junior High School - Mathematics Department", "principal_lcnhs",
        "Bachelor of Secondary Education Major in Mathematics", "Manuel S. Enverga University Foundation",
        None, {},
    ),
    (
        "louise.deguzman", "Louise", "Flores", "De Guzman", "Female", "Married",
        date(1981, 12, 3), date(2008, 6, 10), Role.TEACHING, "lcnhs",
        "Master Teacher I", 18, "Senior High School - HUMSS Strand", "principal_lcnhs",
        "Bachelor of Secondary Education Major in Social Studies", "Philippine Normal University",
        "Master of Arts in Education Major in Social Science", {},
    ),
    (
        "ramon.catapang", "Ramon", "Quinto", "Catapang", "Male", "Married",
        date(1988, 9, 15), date(2016, 6, 13), Role.TEACHING, "lcnhs",
        "Teacher II", 12, "Senior High School - TVL Track", "principal_lcnhs",
        "Bachelor of Technical Teacher Education", "Southern Luzon State University",
        None, {},
    ),
    (
        "ricardo.dalisay", "Ricardo", "Moreno", "Dalisay", "Male", "Single",
        date(1993, 11, 21), date(2019, 7, 1), Role.NON_TEACHING, "lcnhs",
        "Registrar I", 11, "Office of the School Registrar", "principal_lcnhs",
        "Bachelor of Science in Public Administration", "Manuel S. Enverga University Foundation",
        None, {},
    ),

    # --- Gulang-Gulang National High School (6) ---
    (
        "principal_ggnhs", "Carmela", "Aquino", "Soriano", "Female", "Married",
        date(1976, 4, 7), date(2006, 6, 5), Role.PRINCIPAL, "ggnhs",
        "School Principal II", 20, "School Administration", "superintendent",
        "Bachelor of Secondary Education Major in Filipino", "Philippine Normal University",
        "Master of Arts in Education Major in Educational Management", {},
    ),
    (
        "angelo.aquino", "Angelo", "Fernandez", "Aquino", "Male", "Single",
        date(1996, 2, 17), date(2020, 10, 5), Role.TEACHING, "ggnhs",
        "Teacher I", 11, "Junior High School - Araling Panlipunan Department", "principal_ggnhs",
        "Bachelor of Secondary Education Major in Social Studies", "Southern Luzon State University",
        None, {},
    ),
    (
        "bianca.velasco", "Bianca", "Reyes", "Velasco", "Female", "Married",
        date(1989, 7, 9), date(2014, 6, 2), Role.TEACHING, "ggnhs",
        "Teacher III", 13, "Junior High School - Science Department", "principal_ggnhs",
        "Bachelor of Secondary Education Major in Physical Science", "Southern Luzon State University",
        "Master of Arts in Education Major in Science Education", {},
    ),
    (
        "noel.macaraig", "Noel", "Salazar", "Macaraig", "Male", "Married",
        date(1980, 10, 26), date(2007, 6, 4), Role.TEACHING, "ggnhs",
        "Master Teacher I", 18, "Senior High School - ABM Strand", "principal_ggnhs",
        "Bachelor of Secondary Education Major in Mathematics", "Manuel S. Enverga University Foundation",
        "Master in Business Administration", {},
    ),
    (
        "hannah.villareal", "Hannah", "Pascual", "Villareal", "Female", "Single",
        date(1998, 1, 14), date(2022, 8, 22), Role.TEACHING, "ggnhs",
        "Teacher I", 11, "Junior High School - Filipino Department", "principal_ggnhs",
        "Bachelor of Secondary Education Major in Filipino", "Southern Luzon State University",
        None, {},
    ),
    (
        "rica.villanueva", "Rica", "Javier", "Villanueva", "Female", "Married",
        date(1992, 5, 3), date(2018, 9, 17), Role.NON_TEACHING, "ggnhs",
        "Administrative Assistant II", 8, "School Administration", "principal_ggnhs",
        "Bachelor of Science in Accounting Technology", "Sacred Heart College of Lucena",
        None, {},
    ),

    # --- Lucena West I Elementary School (5) ---
    (
        "principal_west1", "Teresa", "Bautista", "Mendoza", "Female", "Married",
        date(1975, 8, 19), date(2005, 6, 1), Role.PRINCIPAL, "west1",
        "School Principal II", 20, "School Administration", "superintendent",
        "Bachelor of Elementary Education", "Philippine Normal University",
        "Master of Arts in Education Major in Elementary Education", {},
    ),
    (
        "juandelacruz", "Juan", "Bautista", "Dela Cruz", "Male", "Married",
        date(1990, 6, 24), date(2016, 6, 6), Role.TEACHING, "west1",
        "Teacher II", 12, "Intermediate Level (Grades 4-6)", "principal_west1",
        "Bachelor of Elementary Education", "Southern Luzon State University",
        None, {},
    ),
    (
        "irene.manalo", "Irene", "Cordero", "Manalo", "Female", "Married",
        date(1982, 3, 29), date(2009, 6, 1), Role.TEACHING, "west1",
        "Master Teacher I", 18, "Primary Level (Grades 1-3)", "principal_west1",
        "Bachelor of Elementary Education", "Sacred Heart College of Lucena",
        "Master of Arts in Education Major in Reading Education", {},
    ),
    (
        "camille.enriquez", "Camille", "Hernandez", "Enriquez", "Female", "Single",
        date(1994, 12, 8), date(2019, 6, 3), Role.TEACHING, "west1",
        "SPED Teacher I", 14, "Special Education (SPED) Program", "principal_west1",
        "Bachelor of Elementary Education Major in Special Education", "Philippine Normal University",
        None, {},
    ),
    (
        "grace.villanueva", "Grace", "Pascual", "Villanueva", "Female", "Single",
        date(1995, 9, 2), date(2020, 2, 10), Role.NON_TEACHING, "west1",
        "Administrative Aide VI", 6, "School Administration", "principal_west1",
        "Bachelor of Science in Office Administration", "City College of Lucena",
        None, {"eligibility": "Subprofessional"},
    ),

    # --- Lucena South I Elementary School (5) ---
    (
        "principal_south1", "Rogelio", "Navarro", "Bautista", "Male", "Married",
        date(1977, 11, 12), date(2007, 6, 4), Role.PRINCIPAL, "south1",
        "School Principal I", 19, "School Administration", "superintendent",
        "Bachelor of Elementary Education", "Southern Luzon State University",
        "Master of Arts in Education Major in Educational Leadership", {},
    ),
    (
        "patricia.lim", "Patricia", "Valdez", "Lim", "Female", "Widowed",
        date(1988, 4, 25), date(2015, 6, 1), Role.TEACHING, "south1",
        "Teacher II", 12, "Primary Level (Grades 1-3)", "principal_south1",
        "Bachelor of Elementary Education", "Manuel S. Enverga University Foundation",
        None, {"solo_parent": True},
    ),
    (
        "dennis.atienza", "Dennis", "Mercado", "Atienza", "Male", "Married",
        date(1987, 1, 31), date(2013, 6, 3), Role.TEACHING, "south1",
        "Teacher III", 13, "Intermediate Level (Grades 4-6)", "principal_south1",
        "Bachelor of Elementary Education", "Southern Luzon State University",
        "Master of Arts in Education Major in Educational Management", {},
    ),
    (
        "analyn.cabrera", "Analyn", "Gomez", "Cabrera", "Female", "Single",
        date(1997, 7, 16), date(2022, 8, 22), Role.TEACHING, "south1",
        "Teacher I", 11, "Kindergarten Education", "principal_south1",
        "Bachelor of Early Childhood Education", "Sacred Heart College of Lucena",
        None, {},
    ),
    (
        "novie.cordero", "Novie", "Espinoza", "Cordero", "Female", "Married",
        date(1991, 2, 6), date(2018, 4, 2), Role.NON_TEACHING, "south1",
        "Administrative Assistant II", 8, "School Administration", "principal_south1",
        "Bachelor of Science in Business Administration", "City College of Lucena",
        None, {},
    ),

    # --- Lucena East I Elementary School (5) ---
    (
        "principal_east1", "Danilo", "Cruz", "Reyes", "Male", "Married",
        date(1978, 5, 20), date(2008, 6, 2), Role.PRINCIPAL, "east1",
        "School Principal I", 19, "School Administration", "superintendent",
        "Bachelor of Elementary Education", "Manuel S. Enverga University Foundation",
        "Master of Arts in Education Major in Educational Management", {},
    ),
    (
        "clarissa.reyes", "Clarissa", "Mendoza", "Reyes", "Female", "Married",
        date(1983, 9, 10), date(2010, 6, 7), Role.TEACHING, "east1",
        "Master Teacher I", 18, "Intermediate Level (Grades 4-6)", "principal_east1",
        "Bachelor of Elementary Education", "Philippine Normal University",
        "Master of Arts in Education Major in Curriculum and Instruction", {},
    ),
    (
        "jerome.ilagan", "Jerome", "Ibarra", "Ilagan", "Male", "Single",
        date(1996, 12, 19), date(2021, 9, 6), Role.TEACHING, "east1",
        "Teacher I", 11, "Intermediate Level (Grades 4-6)", "principal_east1",
        "Bachelor of Elementary Education", "Southern Luzon State University",
        None, {},
    ),
    (
        "sheila.capistrano", "Sheila", "Luna", "Capistrano", "Female", "Married",
        date(1990, 3, 4), date(2016, 6, 6), Role.TEACHING, "east1",
        "Teacher II", 12, "Primary Level (Grades 1-3)", "principal_east1",
        "Bachelor of Elementary Education", "City College of Lucena",
        None, {},
    ),
    (
        "mylene.javier", "Mylene", "Ramos", "Javier", "Female", "Married",
        date(1993, 8, 13), date(2019, 11, 4), Role.NON_TEACHING, "east1",
        "Administrative Aide VI", 6, "School Administration", "principal_east1",
        "Bachelor of Science in Business Administration", "City College of Lucena",
        None, {"eligibility": "Subprofessional"},
    ),
]

# Account registration queue (backed by inactive User rows so HR can live-approve/reject)
REGISTRATION_QUEUE = [
    {
        "username": "kristine.racelis",
        "first_name": "Kristine",
        "middle_name": "Bautista",
        "last_name": "Racelis",
        "sex": "Female",
        "role": Role.TEACHING,
        "school_key": "lcnhs",
        "position": "Teacher I",
        "sg": 11,
        "department": "Junior High School - Science Department",
        "email": "kristine.racelis@deped.gov.ph",
        "status": "pending",
        "rejection_reason": "",
    },
    {
        "username": "alvin.zanares",
        "first_name": "Alvin",
        "middle_name": "Ocampo",
        "last_name": "Zanares",
        "sex": "Male",
        "role": Role.TEACHING,
        "school_key": "ggnhs",
        "position": "Teacher I",
        "sg": 11,
        "department": "Senior High School - STEM Strand",
        "email": "alvin.zanares@deped.gov.ph",
        "status": "pending",
        "rejection_reason": "",
    },
    {
        "username": "lorna.evangelista",
        "first_name": "Lorna",
        "middle_name": "Dizon",
        "last_name": "Evangelista",
        "sex": "Female",
        "role": Role.TEACHING,
        "school_key": "west1",
        "position": "Teacher I",
        "sg": 11,
        "department": "Primary Level (Grades 1-3)",
        "email": "lorna.evangelista@deped.gov.ph",
        "status": "pending",
        "rejection_reason": "",
    },
    {
        "username": "bryan.villaverde",
        "first_name": "Bryan",
        "middle_name": "Flores",
        "last_name": "Villaverde",
        "sex": "Male",
        "role": Role.NON_TEACHING,
        "school_key": "sdo",
        "position": "Administrative Assistant I",
        "sg": 8,
        "department": "Personnel Section",
        "email": "bryan.villaverde@deped.gov.ph",
        "status": "pending",
        "rejection_reason": "",
    },
    {
        "username": "freddie.lopez",
        "first_name": "Freddie",
        "middle_name": "Salazar",
        "last_name": "Lopez",
        "sex": "Male",
        "role": Role.TEACHING,
        "school_key": "south1",
        "position": "Teacher I",
        "sg": 11,
        "department": "Intermediate Level (Grades 4-6)",
        "email": "freddie.lopez.personal@gmail.com",
        "status": "rejected",
        "rejection_reason": "Name and employee station did not match the latest SDO Lucena PSI-POP plantilla. Please re-register with your official @deped.gov.ph address.",
    },
    {
        "username": "ronnie.palacio",
        "first_name": "Ronnie",
        "middle_name": "Moreno",
        "last_name": "Palacio",
        "sex": "Male",
        "role": Role.NON_TEACHING,
        "school_key": "east1",
        "position": "Administrative Aide VI",
        "sg": 6,
        "department": "School Administration",
        "email": "ronnie.palacio88@yahoo.com",
        "status": "rejected",
        "rejection_reason": "Duplicate submission without approved appointment paper reference.",
    },
]

# DepEd Order No. 007, s. 2023 Registry of Qualified Applicants (RQA) pipeline
# Scores: (education /10, training /10, experience /10, demo_teaching /35, trf_exam /25, bei_interview /10)
RECRUITMENT_APPLICANTS = [
    ("Kaye", "Alvarez", "Bernardo", "kaye.bernardo@gmail.com", "09178210411", "Teacher I", "appointment_proposed",
     ("10.00", "9.00", "8.50", "32.50", "22.50", "9.00"), True,
     "Ranked #1 in SDO Lucena Secondary English RQA; endorsed to SDS for original appointment."),
    ("Rico", "Dizon", "Mercado", "rico.mercado@gmail.com", "09178210412", "Teacher I", "appointment_proposed",
     ("9.50", "8.50", "8.00", "31.00", "21.50", "8.50"), True,
     "Ranked #2 in SDO Lucena Elementary RQA; complete CSC Form 212 and PRC authentication."),
    ("Clarisse", "Tolentino", "Magpantay", "clarisse.magpantay@gmail.com", "09178210413", "SPED Teacher I", "background_investigation",
     ("10.00", "9.50", "7.50", "30.50", "21.00", "8.50"), True,
     "Qualified above 50-point DO 7 threshold; character reference check with previous private school ongoing."),
    ("Mark", "Gomez", "Salazar", "mark.salazar@gmail.com", "09178210414", "Teacher II", "interview",
     ("9.00", "8.00", "8.50", "29.50", "20.00", "8.25"), True,
     "Completed HRMPSB Classroom Observation and Behavioral Events Interview."),
    ("Jessa", "Ocampo", "Zurbano", "jessa.zurbano@yahoo.com", "09178210415", "Teacher I", "comparative_assessment",
     ("8.50", "7.50", "6.00", "28.00", "19.50", "0.00"), False,
     "Classroom demonstration and TRF scored; scheduled for HRMPSB BEI panel next week."),
    ("Arnel", "Pascual", "De Chavez", "arnel.dechavez@gmail.com", "09178210416", "Master Teacher I", "comparative_assessment",
     ("10.00", "10.00", "10.00", "33.00", "22.00", "0.00"), False,
     "Promotional applicant under comparative assessment by Division HRMPSB."),
    ("Janice", "Flores", "Magno", "janice.magno@outlook.com", "09178210417", "Administrative Officer II", "initial_evaluation",
     ("9.00", "8.00", "7.50", "0.00", "0.00", "0.00"), False,
     "Non-teaching QS check passed (CS Professional + 24 hrs relevant training); awaiting written exam & BEI."),
    ("Kevin", "Bautista", "Laguerta", "kevin.laguerta@gmail.com", "09178210418", "Registrar I", "initial_evaluation",
     ("8.50", "7.00", "6.50", "0.00", "0.00", "0.00"), False,
     "Initial evaluation of TOR, CSC eligibility, and service record in progress."),
    ("Maricar", "Luna", "Abadilla", "maricar.abadilla@gmail.com", "09178210419", "Teacher I", "applied",
     ("0.00", "0.00", "0.00", "0.00", "0.00", "0.00"), False,
     "Online application folder received; queued for initial Qualification Standards (QS) check."),
    ("Gerald", "Ramos", "Talavera", "gerald.talavera@gmail.com", "09178210420", "Administrative Assistant II", "applied",
     ("0.00", "0.00", "0.00", "0.00", "0.00", "0.00"), False,
     "Submitted PDS and CS Subprofessional certificate; awaiting HR screening."),
    ("Cherry", "Navarro", "Malabanan", "cherry.malabanan@gmail.com", "09178210421", "Teacher I", "rejected",
     ("6.00", "4.00", "3.00", "18.50", "11.00", "5.50"), True,
     "Total CAR score (48.00 pts) fell below the 50.00-point RQA qualifying cut-off under DO 7, s. 2023."),
    ("Erwin", "Castillo", "Dimayuga", "erwin.dimayuga@yahoo.com", "09178210422", "Teacher II", "disqualified",
     ("6.00", "2.00", "1.00", "0.00", "0.00", "0.00"), True,
     "Did not meet minimum 1 year relevant teaching experience required under CSC Qualification Standards for Teacher II."),
]
