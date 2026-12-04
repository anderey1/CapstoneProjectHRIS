from django.db import migrations

WEST1_POLYGON = {
    "type": "Polygon",
    "coordinates": [
        [
            [121.6056263, 13.9354598],
            [121.6049343, 13.935466],
            [121.6049235, 13.9343418],
            [121.6056873, 13.9343349],
            [121.6056981, 13.9354591],
            [121.6056263, 13.9354598],
        ]
    ],
}


def seed_west1_boundary(apps, schema_editor):
    School = apps.get_model('core', 'School')
    School.objects.filter(
        name='Lucena West I Elementary School',
        boundary_geojson__isnull=True,
    ).update(boundary_geojson=WEST1_POLYGON)


def unseed_west1_boundary(apps, schema_editor):
    School = apps.get_model('core', 'School')
    School.objects.filter(
        name='Lucena West I Elementary School',
        boundary_geojson=WEST1_POLYGON,
    ).update(boundary_geojson=None)


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0030_school_boundary_and_location_tracking'),
    ]

    operations = [
        migrations.RunPython(seed_west1_boundary, unseed_west1_boundary),
    ]
