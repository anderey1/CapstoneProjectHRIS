from decimal import Decimal
from django.db import migrations

LCNHS_POLYGON = {
    'type': 'Polygon',
    'coordinates': [[[121.6279557, 13.9467396], [121.6282774, 13.9468346], [121.6279489, 13.9477691], [121.6271844, 13.9474073], [121.6274886, 13.9466027], [121.6273599, 13.946479], [121.6272209, 13.9463338], [121.6274498, 13.9460389], [121.6280507, 13.9462191], [121.6279874, 13.9466321], [121.6279557, 13.9467396]]],
}


def seed_lcnhs_boundary(apps, schema_editor):
    School = apps.get_model('core', 'School')
    School.objects.filter(name='Lucena City National High School').update(
        boundary_geojson=LCNHS_POLYGON,
        latitude=Decimal('13.946904'),
        longitude=Decimal('121.627731'),
    )


def unseed_lcnhs_boundary(apps, schema_editor):
    School = apps.get_model('core', 'School')
    School.objects.filter(name='Lucena City National High School').update(
        boundary_geojson=None,
    )


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0032_seed_remaining_school_geojsons'),
    ]

    operations = [
        migrations.RunPython(seed_lcnhs_boundary, unseed_lcnhs_boundary),
    ]
