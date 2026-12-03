from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.views import TokenObtainPairView
from ..throttling import AuthRateThrottle


class MyTokenObtainPairSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)

        # Add custom claims
        token['user_id'] = user.id
        token['role'] = user.role
        token['is_superuser'] = user.is_superuser
        token['username'] = user.username
        if hasattr(user, 'employee_profile'):
            token['employee_id'] = user.employee_profile.id
        return token

    def validate(self, attrs):
        username = attrs.get('username')
        if username and '@' in username:
            from django.contrib.auth import get_user_model
            User = get_user_model()
            matches = list(User.objects.filter(email__iexact=username)[:2])
            if len(matches) == 1:
                attrs['username'] = matches[0].username

        data = super().validate(attrs)
        data['id'] = self.user.id
        data['role'] = self.user.role
        data['is_superuser'] = self.user.is_superuser
        data['username'] = self.user.username
        if hasattr(self.user, 'employee_profile'):
            data['employee_id'] = self.user.employee_profile.id
        return data


class MyTokenObtainPairView(TokenObtainPairView):
    serializer_class = MyTokenObtainPairSerializer
    throttle_classes = [AuthRateThrottle]
