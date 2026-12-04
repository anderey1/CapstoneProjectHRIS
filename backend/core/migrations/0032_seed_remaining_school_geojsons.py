from decimal import Decimal
from django.db import migrations

SCHOOL_BOUNDARIES = {
    'Schools Division Office - Lucena City': {
        'boundary_geojson': {
            'type': 'Polygon',
            'coordinates': [[[121.6049341, 13.9345935], [121.6049317, 13.9343694], [121.6050542, 13.9343681], [121.6050567, 13.9345922], [121.6049341, 13.9345935]]],
        },
        'latitude': Decimal('13.934481'),
        'longitude': Decimal('121.604994'),
    },
    'Lucena East I Elementary School': {
        'boundary_geojson': {
            'type': 'Polygon',
            'coordinates': [[[121.6175634, 13.9338095], [121.6176787, 13.9331248], [121.6179389, 13.9331534], [121.6185209, 13.9330259], [121.6186631, 13.9333174], [121.6183734, 13.9335908], [121.6183627, 13.9338563], [121.6181186, 13.9338719], [121.6179898, 13.9339891], [121.6175634, 13.9338095]]],
        },
        'latitude': Decimal('13.933508'),
        'longitude': Decimal('121.618113'),
    },
    'Gulang-Gulang National High School': {
        'boundary_geojson': {
            'type': 'Polygon',
            'coordinates': [[[121.6083475, 13.9600469], [121.6086512, 13.9591385], [121.6090109, 13.9593693], [121.6090042, 13.9601398], [121.6089515, 13.960125], [121.6088425, 13.9602239], [121.6083475, 13.9600469]]],
        },
        'latitude': Decimal('13.959681'),
        'longitude': Decimal('121.608679'),
    },
    'Lucena South I Elementary School': {
        'boundary_geojson': {
            'type': 'Polygon',
            'coordinates': [[[121.6073146, 13.9182283], [121.6081649, 13.9178117], [121.6084767, 13.9183467], [121.6076043, 13.9187223], [121.6073146, 13.9182283]]],
        },
        'latitude': Decimal('13.918267'),
        'longitude': Decimal('121.607896'),
    },
    'Lucena West I Elementary School': {
        'boundary_geojson': {
            'type': 'Polygon',
            'coordinates': [[[121.6056263, 13.9354598], [121.6049343, 13.935466], [121.6049235, 13.9343418], [121.6056873, 13.9343349], [121.6056981, 13.9354591], [121.6056263, 13.9354598]]],
        },
        'latitude': Decimal('13.934900'),
        'longitude': Decimal('121.605311'),
    },
}


def seed_remaining_boundaries(apps, schema_editor):
    School = apps.get_model('core', 'School')
    for name, data in SCHOOL_BOUNDARIES.items():
        School.objects.filter(name=name).update(
            boundary_geojson=data['boundary_geojson'],
            latitude=data['latitude'],
            longitude=data['longitude'],
        )


def unseed_remaining_boundaries(apps, schema_editor):
    School = apps.get_model('core', 'School')
    for name in (
        'Schools Division Office - Lucena City',
        'Lucena East I Elementary School',
        'Gulang-Gulang National High School',
        'Lucena South I Elementary School',
    ):
        School.objects.filter(name=name).update(boundary_geojson=None)


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0031_seed_west1_geojson'),
    ]

    operations = [
        migrations.RunPython(seed_remaining_boundaries, unseed_remaining_boundaries),
    ]
