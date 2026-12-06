# The table idempotency_records of the Django store.

from django.db import migrations, models

import formwright_idempotency.django.models


class Migration(migrations.Migration):
    initial = True

    dependencies = ()

    operations = (
        migrations.CreateModel(
            name="IdempotencyRecord",
            fields=[
                (
                    "store_key",
                    formwright_idempotency.django.models.FixedCharField(
                        max_length=64, primary_key=True, serialize=False
                    ),
                ),
                (
                    "fingerprint",
                    formwright_idempotency.django.models.FixedCharField(max_length=64),
                ),
                ("state", models.CharField(max_length=16)),
                ("token", models.CharField(max_length=64)),
                ("status", models.IntegerField(null=True)),
                ("headers", models.TextField(default="[]")),
                ("body", models.BinaryField(null=True)),
                ("expires_at", models.BigIntegerField(db_index=True)),
            ],
            options={
                "db_table": "idempotency_records",
            },
        ),
    )
