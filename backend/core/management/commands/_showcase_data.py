"""Reference constants and fixtures for seed_showcase_data."""
import base64
from decimal import Decimal
from core.models import Applicant, LeaveRequest, ProvidentLoan

DEFAULT_PASSWORD = "password123"

SALARY_GRADES = [
    (6, Decimal("17553.00"), "Administrative Aide VI"),
    (11, Decimal("28512.00"), "Teacher I"),
    (12, Decimal("30898.00"), "Teacher II"),
    (13, Decimal("33575.00"), "Teacher III"),
    (14, Decimal("36619.00"), "Teacher IV / Head Teacher I"),
    (15, Decimal("39672.00"), "Teacher V / Head Teacher II"),
    (16, Decimal("43030.00"), "Teacher VI / Head Teacher III"),
    (18, Decimal("50601.00"), "Master Teacher I / Accountant III"),
    (19, Decimal("55614.00"), "Master Teacher II / Principal I / AO V"),
    (20, Decimal("62100.00"), "Master Teacher III / Principal II"),
    (21, Decimal("68918.00"), "Master Teacher IV / Principal III"),
    (22, Decimal("76903.00"), "Principal IV"),
    (26, Decimal("124792.00"), "Schools Division Superintendent"),
]

SCHOOLS = [
    ("LCNHS", "13.936700", "121.615000", 150),
    ("South 1", "13.921000", "121.611000", 150),
    ("West 1", "13.931000", "121.608000", 150),
    ("North 1", "13.952000", "121.621000", 150),
    ("East 1", "13.938000", "121.625000", 150),
    ("Division Office - Lucena City", "13.937200", "121.617800", 200),
]

STATIONS = [
    "LCNHS",
    "South 1",
    "West 1",
    "North 1",
    "East 1",
]

FEMALE_NAMES = [
    "Maria", "Marites", "Clarissa", "Patricia", "Helen", "Teresa", "Lourdes",
    "Grace", "Janice", "Kaye", "Rica", "Novie", "Edna", "Leticia", "Mylene",
    "Rowena", "Jocelyn", "Alma", "Norie", "Sheryl", "Dahlia", "Imelda",
]

MALE_NAMES = [
    "Juan", "Angelo", "Roberto", "Ricardo", "Eduardo", "Danilo", "Rogelio",
    "Arthur", "Mark", "Rico", "Ronnie", "Nestor", "Virgilio", "Rodrigo",
    "Freddie", "Elmer", "Ramon", "Joel", "Randy", "Alfredo", "Nilo", "Peter",
]

LAST_NAMES = [
    "Santos", "Cruz", "Reyes", "Lim", "Mendoza", "Aquino", "Dizon",
    "Valenzuela", "Navarro", "Garcia", "Bautista", "Villanueva", "Bernardo",
    "Mercado", "Magno", "Salazar", "Tolentino", "Fernandez", "Pascual",
    "Castillo", "Moreno", "Alvarez", "Luna", "Ramos", "Perez", "Dalisay",
]

LUCENA_BARANGAYS = [
    "Brgy. Gulang-Gulang, Lucena City, Quezon",
    "Brgy. Ibabang Dupay, Lucena City, Quezon",
    "Brgy. Cotta, Lucena City, Quezon",
    "Brgy. Isabang, Lucena City, Quezon",
    "Brgy. Market View, Lucena City, Quezon",
    "Brgy. Bocohan, Lucena City, Quezon",
    "Brgy. Mayao Castillo, Lucena City, Quezon",
    "Brgy. Ilayang Iyam, Lucena City, Quezon",
    "Brgy. Domoit, Lucena City, Quezon",
    "Brgy. Silangang Mayao, Lucena City, Quezon",
]

BIRTHPLACES = [
    "Lucena City, Quezon",
    "Tayabas City, Quezon",
    "Sariaya, Quezon",
    "Pagbilao, Quezon",
    "Candelaria, Quezon",
    "Gumaca, Quezon",
]

MIDDLE_NAMES = [
    "Alvarez", "Bautista", "Cordero", "Dizon", "Espinoza", "Flores", "Gomez",
    "Hernandez", "Ibarra", "Javier", "Luna", "Mendoza", "Navarro", "Ocampo",
    "Pascual", "Quinto", "Ramos", "Salazar", "Tolentino", "Valdez",
]

DEPARTMENTS = [
    "Junior High School - English",
    "Junior High School - Mathematics",
    "Junior High School - Science",
    "Senior High School - STEM",
    "Senior High School - HUMSS",
    "Elementary Education - Math",
    "Primary Grade Department",
    "Social Studies Department",
    "Science Department",
    "Technical Vocational Department",
]

TEACHING_POSITIONS = [
    ("Teacher I", 11),
    ("Teacher II", 12),
    ("Teacher III", 13),
    ("Master Teacher I", 18),
    ("Master Teacher II", 19),
]

NON_TEACHING_POSITIONS = [
    ("Administrative Officer II", 12),
    ("Administrative Assistant II", 11),
    ("Registrar I", 11),
    ("Administrative Aide VI", 6),
]

LEAVE_TYPES = [choice[0] for choice in LeaveRequest.TYPE_CHOICES]
LEAVE_STATUSES = [choice[0] for choice in LeaveRequest.STATUS_CHOICES]
LOAN_STATUSES = [choice[0] for choice in ProvidentLoan.STATUS_CHOICES]
APPLICANT_STATUSES = [choice[0] for choice in Applicant.STATUS_CHOICES]
POSITIONS_APPLIED = [choice[0] for choice in Applicant._meta.get_field("position_applied").choices]

TEACHING_STAGES = [
    "pending_checking",
    "pending_supervisor",
    "pending_records",
    "pending_hr",
]
STANDARD_STAGES = [
    "pending_supervisor",
    "pending_hr",
    "pending_superintendent",
]

PNG_BYTES = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)
