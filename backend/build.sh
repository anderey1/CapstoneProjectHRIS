#!/usr/bin/env bash
set -o errexit

pip install -r requirements.txt
python manage.py collectstatic --noinput
python manage.py migrate

if python manage.py shell -c "from django.contrib.auth import get_user_model; from core.models import Employee; User = get_user_model(); raise SystemExit(0 if not User.objects.exists() and not Employee.objects.exists() else 1)"; then
  echo "Empty database detected. Running initial seed_showcase_data..."
  python manage.py seed_showcase_data --reset --yes --force
else
  echo "Database already contains users or employees. Skipping seed_showcase_data."
fi
