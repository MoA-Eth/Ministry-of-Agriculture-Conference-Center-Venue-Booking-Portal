"""
Serializers for the Conference Management System API.
"""
import json
from django.contrib.auth.models import User
from django.db import transaction
from django.db.models import Q
from rest_framework import serializers
from .models import (
    Venue, TechnicalService, SupportService, Booking, 
    SystemUser, UserRoleChoices, TaskAllocation, 
    MaintenanceUpdate, EmailTemplate, BookingStatus, AuditLog,
    SystemSettings, Notification, Department
)

class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = '__all__'

class AuditLogSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.username', read_only=True)
    full_name = serializers.CharField(source='user.system_profile.name', read_only=True)

    class Meta:
        model = AuditLog
        fields = '__all__'

class DailySchedulesField(serializers.JSONField):
    def to_internal_value(self, data):
        if isinstance(data, str):
            try: 
                data = json.loads(data)
            except: 
                raise serializers.ValidationError('Invalid JSON.')
        return super().to_internal_value(data)

class RegisterSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    email = serializers.EmailField()
    password = serializers.CharField(min_length=8, write_only=True)
    role = serializers.ChoiceField(choices=UserRoleChoices.choices, default='organizer')

    def validate_email(self, value):
        if User.objects.filter(username=value).exists(): 
            raise serializers.ValidationError('Email exists.')
        return value.lower().strip()

    @transaction.atomic
    def create(self, validated_data):
        email = validated_data['email']
        name = validated_data['name']
        password = validated_data['password']
        
        name_parts = name.split(' ')
        first_name = name_parts[0]
        last_name = ' '.join(name_parts[1:]) if len(name_parts) > 1 else ''
        
        django_user = User.objects.create_user(
            username=email, email=email, password=password, 
            first_name=first_name, last_name=last_name
        )
        return SystemUser.objects.create(
            user=django_user, name=name, email=email, 
            role=validated_data.get('role', 'organizer')
        )

class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

class SystemUserSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8, required=False)
    has_login = serializers.SerializerMethodField()

    class Meta: 
        model = SystemUser
        fields = ['id', 'name', 'email', 'role', 'created_at', 'password', 'has_login']
        read_only_fields = ['id', 'created_at', 'has_login']

    def get_has_login(self, obj): 
        return obj.user_id is not None

    def validate_name(self, value):
        cleaned = (value or '').strip()
        if not cleaned:
            raise serializers.ValidationError('Full name is required.')
        return cleaned

    def validate_email(self, value):
        normalized = (value or '').strip().lower()
        if not normalized:
            raise serializers.ValidationError('Email address is required.')
        qs = SystemUser.objects.filter(email__iexact=normalized)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('A user with this email already exists.')
        return normalized

    @staticmethod
    def _split_name(full_name):
        parts = [p for p in (full_name or '').strip().split(' ') if p]
        first_name = (parts[0] if parts else '')[:150]
        last_name = (' '.join(parts[1:]) if len(parts) > 1 else '')[:150]
        return first_name, last_name

    @transaction.atomic
    def create(self, validated_data):
        password = validated_data.pop('password', None)
        name = validated_data.get('name', '').strip()
        email = validated_data.get('email', '').strip().lower()
        role = validated_data.get('role', 'organizer')
        validated_data['name'] = name
        validated_data['email'] = email

        first_name, last_name = self._split_name(name)
        existing_auth = User.objects.filter(Q(username__iexact=email) | Q(email__iexact=email)).first()

        django_user = None
        if existing_auth is not None:
            has_profile = SystemUser.objects.filter(user=existing_auth).exists()
            if has_profile:
                raise serializers.ValidationError({'email': 'A user account with this email already exists.'})
            # Re-link existing orphan Django auth user cleanly instead of failing
            django_user = existing_auth
            django_user.username = email
            django_user.email = email
            django_user.first_name = first_name
            django_user.last_name = last_name
            if password:
                django_user.set_password(password)
            if role == 'system_admin':
                django_user.is_staff = True
            django_user.save()
        elif password:
            django_user = User.objects.create_user(
                username=email,
                email=email,
                password=password,
                first_name=first_name,
                last_name=last_name,
                is_staff=(role == 'system_admin'),
            )

        validated_data['user'] = django_user
        return SystemUser.objects.create(**validated_data)

    @transaction.atomic
    def update(self, instance, validated_data):
        password = validated_data.pop('password', None)
        new_email = validated_data.get('email', instance.email).strip().lower()
        new_name = validated_data.get('name', instance.name).strip()
        new_role = validated_data.get('role', instance.role)
        validated_data['email'] = new_email
        validated_data['name'] = new_name

        # Check conflict with unrelated auth Users before mutating
        conflict_qs = User.objects.filter(Q(username__iexact=new_email) | Q(email__iexact=new_email))
        if instance.user_id:
            conflict_qs = conflict_qs.exclude(pk=instance.user_id)
        if conflict_qs.exists():
            raise serializers.ValidationError({'email': 'Another login account already uses this email address.'})

        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()

        first_name, last_name = self._split_name(new_name)
        if instance.user:
            try:
                instance.user.username = new_email
                instance.user.email = new_email
                if 'name' in validated_data:
                    instance.user.first_name = first_name
                    instance.user.last_name = last_name
                if password:
                    instance.user.set_password(password)
                if new_role == 'system_admin':
                    instance.user.is_staff = True
                elif instance.user.is_staff and not instance.user.is_superuser:
                    instance.user.is_staff = False
                instance.user.save()
            except Exception as e:
                raise serializers.ValidationError({'error': f"Failed to update linked login account: {str(e)}"})
        elif password:
            django_user = User.objects.create_user(
                username=new_email,
                email=new_email,
                password=password,
                first_name=first_name,
                last_name=last_name,
                is_staff=(new_role == 'system_admin'),
            )
            instance.user = django_user
            instance.save(update_fields=['user'])

        return instance

class VenueSerializer(serializers.ModelSerializer):
    class Meta:
        model = Venue
        fields = '__all__'

    def to_internal_value(self, data):
        if hasattr(data, 'dict'):
            data_dict = data.dict()
        else:
            data_dict = data.copy() if hasattr(data, 'copy') else dict(data)
            
        included = data_dict.get('included_services')
        
        if isinstance(included, str) and included.strip():
            try:
                data_dict['included_services'] = json.loads(included)
            except json.JSONDecodeError:
                data_dict['included_services'] = []
        elif not included:
            data_dict['included_services'] = []
            
        return super().to_internal_value(data_dict)

    def to_representation(self, instance):
        rep = super().to_representation(instance)
        rep['cleaning_exceptions'] = {
            str(m.date): {'start': str(m.start_time)[:5], 'end': str(m.end_time)[:5]} 
            for m in instance.maintenance_updates.all()
        }
        return rep

    def update(self, instance, validated_data):
        exceptions = validated_data.pop('cleaning_exceptions', None)
        instance = super().update(instance, validated_data)
        if exceptions is not None:
            MaintenanceUpdate.objects.filter(venue=instance).delete()
            for date_str, times in exceptions.items():
                MaintenanceUpdate.objects.create(
                    venue=instance, date=date_str, 
                    start_time=times['start'], end_time=times['end']
                )
        return instance

class TechnicalServiceSerializer(serializers.ModelSerializer):
    class Meta: 
        model = TechnicalService
        fields = '__all__'

class SupportServiceSerializer(serializers.ModelSerializer):
    class Meta: 
        model = SupportService
        fields = '__all__'

class DepartmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Department
        fields = '__all__'

class BookingSerializer(serializers.ModelSerializer):
    venue_name = serializers.CharField(source='venue.name', read_only=True)
    venue_capacity = serializers.IntegerField(source='venue.capacity', read_only=True)
    booked_by_name = serializers.SerializerMethodField()
    management_approved_by_name = serializers.CharField(source='management_approved_by.system_profile.name', read_only=True)
    override_marked_by_name = serializers.SerializerMethodField()
    daily_schedules = DailySchedulesField(required=False, default=list)
    organization = serializers.CharField(
        required=True,
        allow_blank=False,
        max_length=255,
        error_messages={
            'required': 'Organization/Department is required.',
            'blank': 'Organization/Department cannot be blank.'
        }
    )
    
    assigned_tech = serializers.JSONField(required=False, write_only=True)
    technical_services = serializers.PrimaryKeyRelatedField(many=True, queryset=TechnicalService.objects.all(), required=False)
    support_services = serializers.PrimaryKeyRelatedField(many=True, queryset=SupportService.objects.all(), required=False)
    unavailable_technical_services = serializers.PrimaryKeyRelatedField(many=True, queryset=TechnicalService.objects.all(), required=False)
    unavailable_support_services = serializers.PrimaryKeyRelatedField(many=True, queryset=SupportService.objects.all(), required=False)

    def validate_organization(self, value):
        if not value or not str(value).strip():
            raise serializers.ValidationError('Organization/Department is required.')
        return str(value).strip()

    def validate_letter_attachment(self, file_obj):
        if not file_obj:
            return file_obj
        name = (getattr(file_obj, 'name', '') or '').lower()
        allowed_exts = ('.pdf', '.doc', '.docx')
        if not any(name.endswith(ext) for ext in allowed_exts):
            raise serializers.ValidationError(
                'Unsupported file format. Please upload a PDF or Word document (.pdf, .doc, .docx).'
            )
        max_bytes = 10 * 1024 * 1024
        if getattr(file_obj, 'size', 0) > max_bytes:
            raise serializers.ValidationError(
                'Official request letter exceeds the 10 MB maximum file size.'
            )
        return file_obj

    def validate(self, attrs):
        attrs = super().validate(attrs)
        venue = attrs.get('venue') or (self.instance.venue if self.instance else None)
        tech_services = attrs.get('technical_services')
        if venue and tech_services:
            supported_ids = {str(sid) for sid in (venue.included_services or [])}
            if supported_ids:
                unsupported = [ts.name for ts in tech_services if str(ts.id) not in supported_ids]
                if unsupported:
                    raise serializers.ValidationError({
                        'technical_services': (
                            f"Selected technical requirement(s) are not available for {venue.name}: "
                            f"{', '.join(unsupported)}."
                        )
                    })
        return attrs

    class Meta:
        model = Booking
        fields = '__all__'
        read_only_fields = ['is_override', 'override_note', 'override_marked_by', 'override_marked_at']

    def get_booked_by_name(self, obj):
        try: 
            return obj.user.system_profile.name if obj.user else None
        except: 
            return None

    def get_override_marked_by_name(self, obj):
        if not obj.override_marked_by:
            return None
        try:
            return obj.override_marked_by.system_profile.name
        except Exception:
            return obj.override_marked_by.get_full_name() or obj.override_marked_by.username

    def to_representation(self, instance):
        rep = super().to_representation(instance)
        rep['assigned_tech'] = {str(alloc.date): str(alloc.staff_id) for alloc in instance.allocations.all()}
        return rep

    def update(self, instance, validated_data):
        tech = validated_data.pop('technical_services', None)
        supp = validated_data.pop('support_services', None)
        unavailable_tech = validated_data.pop('unavailable_technical_services', None)
        unavailable_supp = validated_data.pop('unavailable_support_services', None)
        assigned_tech = validated_data.pop('assigned_tech', None)
        
        for attr, value in validated_data.items(): 
            setattr(instance, attr, value)
        instance.save()
        
        if tech is not None: instance.technical_services.set(tech)
        if supp is not None: instance.support_services.set(supp)
        if unavailable_tech is not None: instance.unavailable_technical_services.set(unavailable_tech)
        if unavailable_supp is not None: instance.unavailable_support_services.set(unavailable_supp)
        
        if assigned_tech is not None:
            TaskAllocation.objects.filter(booking=instance).delete()
            for date_str, staff_id in assigned_tech.items():
                if staff_id: 
                    TaskAllocation.objects.create(booking=instance, date=date_str, staff_id=staff_id)
        return instance

# =======================================================
# FIXED: Syncing Status choices with the Model
# =======================================================
class BookingStatusSerializer(serializers.Serializer):
    # Using BookingStatus.values ensures 'partial_paid' and 'pending' are allowed!
    status = serializers.ChoiceField(choices=BookingStatus.choices)
    rejection_reason = serializers.CharField(required=False, allow_blank=True, default='')

class TaskAllocationSerializer(serializers.ModelSerializer):
    class Meta: 
        model = TaskAllocation
        fields = '__all__'

class MaintenanceUpdateSerializer(serializers.ModelSerializer):
    class Meta: 
        model = MaintenanceUpdate
        fields = '__all__'

class EmailTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = EmailTemplate
        fields = '__all__'

class SystemSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = SystemSettings
        fields = '__all__'