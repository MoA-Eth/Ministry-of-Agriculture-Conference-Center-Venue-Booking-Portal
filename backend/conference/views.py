"""
API views for the Conference Management System.
Full role-based access control with proper permissions.
"""
from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.db import transaction
from django.utils import timezone
from datetime import datetime, time, timedelta, date
from decimal import Decimal
from django.db.models import Q
from django.http import HttpResponse, JsonResponse
import json
from django.views.decorators.csrf import csrf_exempt
from django.utils.decorators import method_decorator
from rest_framework import viewsets, status, filters
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.permissions import IsAuthenticatedOrReadOnly, AllowAny, IsAuthenticated 
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.authtoken.models import Token

from .utils import (
    send_automated_email,
    log_action,
    send_event_management_approval_email,
    send_event_management_rejection_email,
)
from .historical_import import build_historical_template_workbook, process_historical_upload
from .models import Venue, TechnicalService, SupportService, Booking, SystemUser, EmailTemplate, AuditLog, SystemSettings, Notification, Department
from .serializers import (
    RegisterSerializer,
    VenueSerializer,
    TechnicalServiceSerializer,
    SupportServiceSerializer,
    DepartmentSerializer,
    BookingSerializer,
    BookingStatusSerializer,
    SystemUserSerializer,
    EmailTemplateSerializer,
    AuditLogSerializer,
    SystemSettingsSerializer,
    NotificationSerializer,
)
from .permissions import (
    get_role,
    IsSystemAdmin,
    IsEventManagementOrAdmin,
    IsOrganizerOrAdmin,
    IsICTOrAdmin,
    IsCateringOrAdmin,
    IsAuthenticatedOrPublicRead,
    IsLeadership,
    IsEventManagementTeam,
)

# ---------------------------------------------------------------------------
# Authentication Views
# ---------------------------------------------------------------------------
def health_check(request):
    return JsonResponse({"status": "ok"})
class RegisterView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        role = serializer.validated_data.get('role', 'organizer')
        if role != 'organizer':
            return Response(
                {'error': 'Only Event Organizer accounts can be self-registered.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        system_user = serializer.save()
        token, _ = Token.objects.get_or_create(user=system_user.user)
        return Response({
            'token': token.key,
            'user': {
                'id':    system_user.id,
                'name':  system_user.name,
                'email': system_user.email,
                'role':  system_user.role,
            }
        }, status=status.HTTP_201_CREATED)

@method_decorator(csrf_exempt, name='dispatch')
class LoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        email    = (request.data.get('email') or '').strip().lower()
        password = request.data.get('password', '')

        if not email or not password:
            return Response({'error': 'Email and password are required.'}, status=400)

        user = authenticate(username=email, password=password)
        if not user:
            return Response({'error': 'Invalid email or password.'}, status=400)

        if not user.is_active:
            return Response({'error': 'This account has been deactivated.'}, status=403)

        token, _ = Token.objects.get_or_create(user=user)

        try:
            sp = user.system_profile
            user_data = {
                'id':         sp.id,
                'name':       sp.name,
                'email':      sp.email,
                'role':       sp.role,
                'created_at': sp.created_at.isoformat() if sp.created_at else None,
            }
        except SystemUser.DoesNotExist:
            user_data = {
                'id':    user.id,
                'name':  user.get_full_name() or user.username,
                'email': user.email,
                'role':  'system_admin',
            }

        return Response({'token': token.key, 'user': user_data})

class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            sp = request.user.system_profile
            return Response({
                'id':         sp.id,
                'name':       sp.name,
                'email':      sp.email,
                'role':       sp.role,
                'created_at': sp.created_at.isoformat() if sp.created_at else None,
            })
        except SystemUser.DoesNotExist:
            return Response({
                'id':    request.user.id,
                'name':  request.user.get_full_name() or request.user.username,
                'email': request.user.email,
                'role':  'system_admin',
            })

    def patch(self, request):
        try:
            sp = request.user.system_profile
        except SystemUser.DoesNotExist:
            return Response({'error': 'Profile not found.'}, status=404)

        name     = request.data.get('name')
        password = request.data.get('password')
        new_pass = request.data.get('new_password')

        if name:
            sp.name = name
            sp.save()
            request.user.first_name = name.split(' ')[0]
            request.user.last_name  = ' '.join(name.split(' ')[1:]) if ' ' in name else ''
            request.user.save()

        if password and new_pass:
            if not request.user.check_password(password):
                return Response({'error': 'Current password is incorrect.'}, status=400)
            if len(new_pass) < 8:
                return Response({'error': 'New password must be at least 8 characters.'}, status=400)
            request.user.set_password(new_pass)
            request.user.save()
            Token.objects.filter(user=request.user).delete()
            token, _ = Token.objects.get_or_create(user=request.user)
            return Response({'detail': 'Password updated.', 'token': token.key})

        return Response({
            'id':    sp.id, 'name': sp.name,
            'email': sp.email, 'role': sp.role,
        })


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request):
        request.user.auth_token.delete()
        return Response({'detail': 'Successfully logged out.'})


# ---------------------------------------------------------------------------
# Notifications ViewSet
# ---------------------------------------------------------------------------

class NotificationViewSet(viewsets.ModelViewSet):
    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        role = get_role(user)
        return Notification.objects.filter(
            Q(recipient=user) | Q(role_target=role) | Q(role_target='all')
        )

    @action(detail=True, methods=['patch'])
    def read(self, request, pk=None):
        notif = self.get_object()
        notif.is_read = True
        notif.save()
        return Response({'status': 'read'})

    @action(detail=False, methods=['patch'])
    def read_all(self, request):
        user = self.request.user
        role = get_role(user)
        Notification.objects.filter(
            Q(recipient=user) | Q(role_target=role) | Q(role_target='all'),
            is_read=False
        ).update(is_read=True)
        return Response({'status': 'all_read'})


# ---------------------------------------------------------------------------
# Core ViewSets
# ---------------------------------------------------------------------------

class VenueViewSet(viewsets.ModelViewSet):
    queryset           = Venue.objects.all()
    serializer_class   = VenueSerializer
    filter_backends    = [filters.OrderingFilter]
    ordering_fields    = ['id', 'name', 'capacity']
    ordering           = ['id']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [AllowAny()]
        return [IsEventManagementOrAdmin()]

    def perform_update(self, serializer):
        old_instance = self.get_object()
        new_instance = serializer.save()
        
        # Log pricing changes
        if old_instance.price != new_instance.price:
            log_action(
                self.request.user,
                "Venue Price Adjustment",
                f"Venue '{new_instance.name}' price changed from {old_instance.price} to {new_instance.price}",
                self.request
            )
        else:
            log_action(
                self.request.user,
                "Venue Update",
                f"Venue '{new_instance.name}' updated.",
                self.request
            )

    def destroy(self, request, *args, **kwargs):
        from django.db.models.deletion import ProtectedError
        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            return Response(
                {"detail": "This venue cannot be deleted because it has existing bookings associated with it. Please cancel or delete the bookings first."},
                status=status.HTTP_400_BAD_REQUEST
            )


class TechnicalServiceViewSet(viewsets.ModelViewSet):
    queryset = TechnicalService.objects.all()
    serializer_class = TechnicalServiceSerializer
    permission_classes = [IsAuthenticatedOrReadOnly] 

    def perform_update(self, serializer):
        old_instance = self.get_object()
        new_instance = serializer.save()
        if old_instance.price != new_instance.price:
            log_action(
                self.request.user,
                "Service Price Adjustment",
                f"Technical Service '{new_instance.name}' price changed from {old_instance.price} to {new_instance.price}",
                self.request
            )

class SupportServiceViewSet(viewsets.ModelViewSet):
    queryset = SupportService.objects.all()
    serializer_class = SupportServiceSerializer
    permission_classes = [IsAuthenticatedOrReadOnly]

    def perform_update(self, serializer):
        old_instance = self.get_object()
        new_instance = serializer.save()
        if old_instance.price != new_instance.price:
            log_action(
                self.request.user,
                "Service Price Adjustment",
                f"Support Service '{new_instance.name}' price changed from {old_instance.price} to {new_instance.price}",
                self.request
            )


class DepartmentViewSet(viewsets.ModelViewSet):
    queryset = Department.objects.filter(is_active=True)
    serializer_class = DepartmentSerializer
    filter_backends = [filters.OrderingFilter, filters.SearchFilter]
    search_fields = ['name', 'category']
    ordering_fields = ['name', 'category', 'created_at']
    ordering = ['category', 'name']

    def get_permissions(self):
        if self.action in ['list', 'retrieve']:
            return [AllowAny()]
        return [IsAuthenticated()]

    def list(self, request, *args, **kwargs):
        try:
            qs = self.filter_queryset(self.get_queryset())
            data = self.get_serializer(qs, many=True).data
            return Response(data if data is not None else [])
        except Exception:
            return Response([])

    def create(self, request, *args, **kwargs):
        role = get_role(request.user)
        if role not in ('event_management', 'system_admin'):
            raise PermissionDenied('Only Event Management and System Admins can add Ministry executive offices and projects.')
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        role = get_role(request.user)
        if role not in ('event_management', 'system_admin'):
            raise PermissionDenied('Only Event Management and System Admins can update Ministry executive offices and projects.')
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        role = get_role(request.user)
        if role not in ('event_management', 'system_admin'):
            raise PermissionDenied('Only Event Management and System Admins can remove Ministry executive offices and projects.')
        return super().destroy(request, *args, **kwargs)


class BookingViewSet(viewsets.ModelViewSet):
    queryset = Booking.objects.select_related(
        'venue',
        'user',
        'user__system_profile',
        'management_approved_by',
        'management_approved_by__system_profile',
        'override_marked_by',
        'override_marked_by__system_profile',
    ).prefetch_related(
        'technical_services',
        'support_services',
        'unavailable_technical_services',
        'unavailable_support_services',
        'allocations',
    )
    serializer_class   = BookingSerializer
    permission_classes = [IsAuthenticatedOrPublicRead]
    parser_classes     = [MultiPartParser, FormParser, JSONParser]
    filter_backends    = [filters.OrderingFilter]
    ordering_fields    = ['created_at', 'start_date', 'status']
    ordering           = ['-created_at']

    def paginate_queryset(self, queryset):
        is_public = self.request.query_params.get('public', 'false').lower() == 'true'
        all_param = self.request.query_params.get('all', 'false').lower() == 'true'
        # Do not paginate public schedule/calendar requests so all active bookings appear
        if is_public or all_param:
            return None
        return super().paginate_queryset(queryset)

    def finalize_response(self, request, response, *args, **kwargs):
        # Prevent browser HTTP caching on booking API responses
        response['Cache-Control'] = 'no-cache, no-store, must-revalidate, max-age=0'
        response['Pragma'] = 'no-cache'
        response['Expires'] = '0'
        return super().finalize_response(request, response, *args, **kwargs)

    def perform_update(self, serializer):
        instance = self.get_object()
        old_status = instance.status
        booking = serializer.save()
        new_status = booking.status

        if old_status != new_status:
            self._trigger_email(booking, new_status)

    def _trigger_email(self, booking, status):
        valid_triggers = ['pending', 'management_approved', 'management_rejected', 'partial_paid', 'paid', 'approved', 'rejected', 'cancelled', 'completed', 'dates_amended']
        if status in valid_triggers:
            import threading
            def run_email():
                from conference.models import Booking
                from conference.utils import send_automated_email
                try:
                    fresh_booking = Booking.objects.select_related('venue').get(id=booking.id)
                    send_automated_email(fresh_booking, status)
                except Exception as e:
                    print(f"[BACKGROUND EMAIL ERROR] {e}")

            thread = threading.Thread(target=run_email)
            thread.start()

    def get_permissions(self):
        if self.action in ['create', 'track', 'public_cancel', 'public_edit']:
            return [AllowAny()]
        return super().get_permissions()

    def get_queryset(self):
        qs = super().get_queryset()
        is_public = self.request.query_params.get('public', 'false').lower() == 'true'
        if is_public:
            return qs.filter(status__in=['pending', 'management_approved', 'partial_paid', 'paid', 'approved', 'completed'])

        user = self.request.user
        if user.is_authenticated:
            role = get_role(user)
            if role in ('system_admin', 'leadership'):
                pass
            elif role in ('event_management', 'admin_finance'):
                # Allow event management & finance to see pending bookings for schedule/calendar awareness,
                # unless explicitly excluded via ?exclude_pending=true
                if self.request.query_params.get('exclude_pending', 'false').lower() == 'true':
                    qs = qs.exclude(status='pending')
            elif role == 'organizer':
                scheduled_q = Q(status__in=['pending', 'management_approved', 'partial_paid', 'paid', 'approved', 'completed'])
                qs = qs.filter(Q(user=user) | scheduled_q).distinct()
            elif role == 'ict_admin':
                qs = qs.exclude(status__in=['pending', 'rejected', 'management_approved']).filter(technical_services__isnull=False).distinct()
            elif role == 'catering_support':
                qs = qs.exclude(status__in=['pending', 'rejected', 'management_approved']).filter(support_services__isnull=False).distinct()
            else:
                qs = qs.none()
        else:
            return qs.none()

        status_filter = self.request.query_params.get('status')
        venue_id = self.request.query_params.get('venue')
        date_from = self.request.query_params.get('date_from')
        date_to = self.request.query_params.get('date_to')

        if status_filter: qs = qs.filter(status=status_filter)
        if venue_id: qs = qs.filter(venue_id=venue_id)
        if date_from: qs = qs.filter(start_date__gte=date_from)
        if date_to: qs = qs.filter(end_date__lte=date_to)
        return qs

    def perform_create(self, serializer):
        user = self.request.user
        as_guest = self.request.data.get('as_guest', 'false').lower() == 'true'

        # ── Load live business rules ────────────────────────────────────────
        rules = SystemSettings.load()

        # ── Rule 1: Waiting Period ──────────────────────────────────────────
        # Standard bookings must be made at least waiting_period_hours in advance.
        # Only VIP Override bookings (is_vip_booking) or Event Management/Admin roles bypass this lead-time restriction.
        start_date_str = serializer.validated_data.get('start_date')
        event_title_str = serializer.validated_data.get('event_title', '')
        is_vip_booking = '⭐ [VIP OVERRIDE]' in event_title_str
        user_role = get_role(user)
        is_privileged_role = user_role in ('event_management', 'system_admin', 'leadership')

        if start_date_str and rules.waiting_period_hours > 0 and not is_vip_booking and not is_privileged_role:
            req_start_time = serializer.validated_data.get('start_time')
            daily_scheds = self.request.data.get('daily_schedules', [])
            if not req_start_time and isinstance(daily_scheds, list) and len(daily_scheds) > 0:
                st_val = daily_scheds[0].get('startTime') or daily_scheds[0].get('start_time')
                if st_val:
                    try:
                        h, m = map(int, str(st_val).split(':')[:2])
                        req_start_time = time(h, m)
                    except ValueError:
                        pass

            start_time_obj = req_start_time if req_start_time else time(8, 30)
            naive_start = datetime.combine(start_date_str, start_time_obj)
            try:
                start_dt = timezone.make_aware(naive_start)
            except Exception:
                start_dt = naive_start.replace(tzinfo=timezone.utc)

            min_allowed = timezone.now() + timedelta(hours=rules.waiting_period_hours)
            if start_dt < min_allowed:
                raise ValidationError(
                    f"Bookings must be made at least {rules.waiting_period_hours} hour(s) in advance according to system business rules. "
                    f"Earliest allowed start date/time is {min_allowed.strftime('%Y-%m-%d %H:%M UTC')}."
                )

        # ── Rule 2: Double-Booking & Buffer Time Prevention ─────────────────
        # Once a booking is submitted and marked as tentative/pending, it blocks
        # the same time slot from being booked by another user.
        venue = serializer.validated_data.get('venue')
        req_start_date = serializer.validated_data.get('start_date')
        req_end_date   = serializer.validated_data.get('end_date')
        req_start_time = serializer.validated_data.get('start_time')
        req_end_time   = serializer.validated_data.get('end_time')
        req_daily_schedules = serializer.validated_data.get('daily_schedules') or self.request.data.get('daily_schedules') or []

        if venue and req_start_date and req_end_date:
            req_intervals = self._extract_daily_intervals(
                req_start_date, req_end_date, req_start_time, req_end_time, req_daily_schedules
            )

            if is_vip_booking:
                # VIP override bookings cannot override existing approved VIP reservations
                vip_conflicts = Booking.objects.filter(
                    venue=venue,
                    status='approved',
                    start_date__lte=req_end_date,
                    end_date__gte=req_start_date,
                )
                for vip_neighbor in vip_conflicts:
                    vip_intervals = self._extract_daily_intervals(
                        vip_neighbor.start_date, vip_neighbor.end_date,
                        vip_neighbor.start_time, vip_neighbor.end_time,
                        vip_neighbor.daily_schedules
                    )
                    common_dates = set(req_intervals.keys()) & set(vip_intervals.keys())
                    for d in common_dates:
                        for req_st, req_et in req_intervals[d]:
                            for v_st, v_et in vip_intervals[d]:
                                req_st_dt = datetime.combine(d, req_st)
                                req_et_dt = datetime.combine(d, req_et)
                                v_st_dt = datetime.combine(d, v_st)
                                v_et_dt = datetime.combine(d, v_et)
                                if req_st_dt < v_et_dt and req_et_dt > v_st_dt:
                                    raise ValidationError(
                                        f"This time slot on {d.strftime('%Y-%m-%d')} is already secured by an approved VIP Override ('{vip_neighbor.event_title}')."
                                    )
            else:
                # Standard bookings: ALL active bookings (including tentative/pending) block the slot
                active_statuses = ['pending', 'management_approved', 'partial_paid', 'paid', 'approved', 'completed']
                buf = timedelta(minutes=rules.buffer_time_minutes) if rules.buffer_time_minutes > 0 else timedelta(0)

                neighbors = Booking.objects.filter(
                    venue=venue,
                    status__in=active_statuses,
                    start_date__lte=req_end_date,
                    end_date__gte=req_start_date,
                )

                for neighbor in neighbors:
                    nbr_intervals = self._extract_daily_intervals(
                        neighbor.start_date, neighbor.end_date,
                        neighbor.start_time, neighbor.end_time,
                        neighbor.daily_schedules
                    )
                    common_dates = set(req_intervals.keys()) & set(nbr_intervals.keys())
                    for d in common_dates:
                        for req_st, req_et in req_intervals[d]:
                            for nbr_st, nbr_et in nbr_intervals[d]:
                                req_st_dt = datetime.combine(d, req_st)
                                req_et_dt = datetime.combine(d, req_et)
                                nbr_st_dt = datetime.combine(d, nbr_st)
                                nbr_et_dt = datetime.combine(d, nbr_et)

                                # Direct slot overlap check
                                if req_st_dt < nbr_et_dt and req_et_dt > nbr_st_dt:
                                    status_disp = neighbor.get_status_display()
                                    raise ValidationError(
                                        f"Time slot conflict on {d.strftime('%Y-%m-%d')}: the requested hours "
                                        f"({req_st.strftime('%H:%M')} - {req_et.strftime('%H:%M')}) overlap with an existing booking "
                                        f"for '{neighbor.event_title}' ({status_disp}: {nbr_st.strftime('%H:%M')} - {nbr_et.strftime('%H:%M')}). "
                                        f"Tentative and pending bookings hold their slots to prevent double-booking."
                                    )

                                # Buffer time check
                                if rules.buffer_time_minutes > 0:
                                    if (req_st_dt - buf) < nbr_et_dt and (req_et_dt + buf) > nbr_st_dt:
                                        status_disp = neighbor.get_status_display()
                                        raise ValidationError(
                                            f"Buffer time conflict on {d.strftime('%Y-%m-%d')}: this venue requires a "
                                            f"{rules.buffer_time_minutes}-minute turnaround buffer between events. "
                                            f"Existing reservation '{neighbor.event_title}' ({status_disp}) occupies {nbr_st.strftime('%H:%M')} - {nbr_et.strftime('%H:%M')}."
                                        )

        if user and user.is_authenticated:
            role = get_role(user)
            if role not in ('organizer', 'event_management', 'leadership', 'system_admin', 'admin_finance'):
                raise PermissionDenied('You do not have permission to create bookings.')
            booking = serializer.save(user=None if as_guest else user)
        else:
            booking = serializer.save(user=None)

        self._trigger_email(booking, 'pending')

        # Notify leadership (MoA Management) instead of Event Management first
        Notification.objects.create(
            role_target='leadership',
            title='New Booking Awaiting Approval',
            message=f"Event '{booking.event_title}' requires MoA Management review.",
            type='info',
            link='#/manage-bookings'
        )

    @staticmethod
    def _extract_daily_intervals(start_date, end_date, start_time, end_time, daily_schedules):
        intervals_by_date = {}
        if isinstance(daily_schedules, list) and len(daily_schedules) > 0:
            for ds in daily_schedules:
                if not isinstance(ds, dict):
                    continue
                d_val = ds.get('date')
                if not d_val:
                    continue
                if isinstance(d_val, str):
                    try:
                        d_obj = datetime.strptime(d_val, '%Y-%m-%d').date()
                    except ValueError:
                        continue
                elif isinstance(d_val, datetime):
                    d_obj = d_val.date()
                elif isinstance(d_val, date):
                    d_obj = d_val
                else:
                    continue

                is_all_day = bool(ds.get('allDay') or ds.get('all_day'))
                if is_all_day:
                    st = time(8, 30)
                    et = time(17, 30)
                else:
                    st_str = ds.get('startTime') or ds.get('start_time')
                    et_str = ds.get('endTime') or ds.get('end_time')
                    st = None
                    et = None
                    if st_str:
                        try:
                            h, m = map(int, str(st_str).split(':')[:2])
                            st = time(h, m)
                        except ValueError:
                            pass
                    if et_str:
                        try:
                            h, m = map(int, str(et_str).split(':')[:2])
                            et = time(h, m)
                        except ValueError:
                            pass

                    # Fallbacks
                    if not st:
                        if isinstance(start_time, time):
                            st = start_time
                        elif isinstance(start_time, str):
                            try:
                                h, m = map(int, start_time.split(':')[:2])
                                st = time(h, m)
                            except ValueError:
                                st = time(8, 30)
                        else:
                            st = time(8, 30)

                    if not et:
                        if isinstance(end_time, time):
                            et = end_time
                        elif isinstance(end_time, str):
                            try:
                                h, m = map(int, end_time.split(':')[:2])
                                et = time(h, m)
                            except ValueError:
                                et = time(17, 30)
                        else:
                            et = time(17, 30)

                intervals_by_date.setdefault(d_obj, []).append((st, et))

        if not intervals_by_date and start_date and end_date:
            s_date = start_date if isinstance(start_date, date) else datetime.strptime(str(start_date), '%Y-%m-%d').date()
            e_date = end_date if isinstance(end_date, date) else datetime.strptime(str(end_date), '%Y-%m-%d').date()
            if isinstance(start_time, time):
                st = start_time
            elif isinstance(start_time, str):
                try:
                    h, m = map(int, start_time.split(':')[:2])
                    st = time(h, m)
                except ValueError:
                    st = time(8, 30)
            else:
                st = time(8, 30)

            if isinstance(end_time, time):
                et = end_time
            elif isinstance(end_time, str):
                try:
                    h, m = map(int, end_time.split(':')[:2])
                    et = time(h, m)
                except ValueError:
                    et = time(17, 30)
            else:
                et = time(17, 30)

            curr = s_date
            while curr <= e_date:
                intervals_by_date.setdefault(curr, []).append((st, et))
                curr += timedelta(days=1)

        return intervals_by_date

    def _handle_vip_clashes(self, booking):
        # Override handles clashes by rejecting existing active bookings
        clashes = Booking.objects.filter(
            venue=booking.venue,
            status__in=['pending', 'management_approved', 'partial_paid', 'paid', 'approved'],
            start_date__lte=booking.end_date,
            end_date__gte=booking.start_date,
        ).exclude(pk=booking.pk)
        
        if booking.start_time and booking.end_time:
            clashes = clashes.filter(
                Q(start_time__isnull=True) | 
                Q(end_time__isnull=True) |
                Q(start_time__lt=booking.end_time, end_time__gt=booking.start_time)
            )
            
        for clash in clashes:
            clash.status = 'rejected'
            clash.rejection_reason = 'Automatically rejected. This slot was overridden by a high-priority VIP/State requirement.'
            clash.save()
            self._trigger_email(clash, 'rejected')

            # Notify the organizer
            if clash.user:
                Notification.objects.create(
                    recipient=clash.user,
                    title='Booking Overridden',
                    message=f"Your booking for '{clash.event_title}' was overridden by a VIP requirement.",
                    type='error',
                    link='#/my-bookings'
                )

    @action(detail=True, methods=['patch'], url_path='update_status', permission_classes=[IsEventManagementOrAdmin])
    def update_status(self, request, pk=None):
        booking = self.get_object()
        old_status = booking.status  # Capture before mutation for audit log
        serializer = BookingStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        new_status = serializer.validated_data['status']
        rejection_reason = serializer.validated_data.get('rejection_reason', '')

        if booking.status == 'cancelled': 
            return Response({'error': 'Cannot modify a cancelled booking.'}, status=400)
        
        if new_status == 'rejected' and not rejection_reason: 
            return Response({'rejection_reason': 'A reason is required when rejecting.'}, status=400)

        # Block processing of pending bookings (they must be management_approved first)
        if booking.status == 'pending' and new_status in ('partial_paid', 'paid', 'approved'):
            return Response({'error': 'This booking must be approved by MoA Management before it can be processed.'}, status=400)

        # Trigger destruction of other events if VIP Override is triggered
        if new_status == 'approved':
            self._handle_vip_clashes(booking)

        booking.status = new_status
        if new_status == 'rejected': 
            booking.rejection_reason = rejection_reason
        
        booking.save()
        
        # Notify the organizer
        if booking.user:
            Notification.objects.create(
                recipient=booking.user,
                title=f'Booking {new_status.title()}',
                message=f"Status for '{booking.event_title}' updated to {new_status}.",
                type='success' if new_status in ('paid', 'approved') else 'warning',
                link='#/my-bookings'
            )

        if new_status in ('partial_paid', 'paid'):
            Notification.objects.create(
                role_target='ict_admin',
                title=f'Booking Payment Confirmed',
                message=f"Payment for '{booking.event_title}' has been confirmed.",
                type='success',
                link='#/manage-bookings'
            )
            Notification.objects.create(
                role_target='system_admin',
                title=f'Booking Payment Confirmed',
                message=f"Payment for '{booking.event_title}' has been confirmed.",
                type='success',
                link='#/manage-bookings'
            )
            Notification.objects.create(
                role_target='event_management',
                title=f'Booking Payment Confirmed',
                message=f"Payment for '{booking.event_title}' has been confirmed.",
                type='success',
                link='#/manage-bookings'
            )

        # Audit Log
        action_name = "Booking Override" if new_status == 'approved' else "Booking Status Change"
        log_action(
            request.user,
            action_name,
            f"Booking MOA-BKG-{booking.id} ({booking.event_title}) status changed from {old_status} to {new_status}.",
            request
        )

        self._trigger_email(booking, new_status)
        return Response(BookingSerializer(booking, context={'request': request}).data)

    @action(detail=True, methods=['patch', 'post'], url_path='set_override', permission_classes=[IsEventManagementTeam])
    def set_override(self, request, pk=None):
        """Assign or remove the Override Booking indicator. Strictly restricted to Event Management Team."""
        if get_role(request.user) != 'event_management':
            raise PermissionDenied('Only authorized Event Management Team members can assign or remove the override indicator.')

        booking = self.get_object()
        raw_val = request.data.get('is_override')
        if raw_val is None:
            target_override = not booking.is_override
        elif isinstance(raw_val, bool):
            target_override = raw_val
        elif isinstance(raw_val, str):
            target_override = raw_val.strip().lower() in ('true', '1', 'yes')
        else:
            target_override = bool(raw_val)

        note = (
            request.data.get('override_note')
            if 'override_note' in request.data
            else (request.data.get('note') if 'note' in request.data else request.data.get('reason', ''))
        )
        note = str(note or '').strip()

        if target_override:
            booking.is_override = True
            booking.override_note = note
            booking.override_marked_by = request.user
            booking.override_marked_at = timezone.now()
            action_label = "Booking Override Indicator Assigned"
            detail_msg = f"Booking MOA-BKG-{booking.id} ({booking.event_title}) marked as Override Booking"
            if note:
                detail_msg += f". Note: {note}"
        else:
            booking.is_override = False
            booking.override_note = ''
            booking.override_marked_by = None
            booking.override_marked_at = None
            action_label = "Booking Override Indicator Removed"
            detail_msg = f"Override Booking indicator removed from MOA-BKG-{booking.id} ({booking.event_title})"
            if note:
                detail_msg += f". Note: {note}"

        booking.save()
        log_action(request.user, action_label, detail_msg, request=request)
        return Response(BookingSerializer(booking, context={'request': request}).data)

    @action(detail=True, methods=['patch'], url_path='approve_management', permission_classes=[IsLeadership])
    def approve_management(self, request, pk=None):
        booking = self.get_object()
        if booking.status != 'pending':
            return Response({'error': 'Only pending bookings can be approved by MoA Management.'}, status=400)

        old_status = booking.status
        booking.status = 'management_approved'
        booking.management_approved_by = request.user
        booking.management_approved_at = timezone.now()
        booking.save()

        # Send notification to event_management role
        Notification.objects.create(
            role_target='event_management',
            title='Booking Approved by MoA Management',
            message=f"Booking '{booking.event_title}' has been approved by MoA Management and is ready for payment processing.",
            type='success',
            link='#/manage-bookings'
        )


        # Notify organizer
        if booking.user:
            Notification.objects.create(
                recipient=booking.user,
                title='Booking Approved by MoA Management',
                message=f"Your booking for '{booking.event_title}' was approved by MoA Management. It is now with the Event Management team for processing.",
                type='success',
                link='#/my-bookings'
            )

        # Audit Log
        log_action(
            request.user,
            "Booking Approved by MoA Management",
            f"Booking MOA-BKG-{booking.id} ({booking.event_title}) was approved by MoA Management.",
            request
        )

        self._trigger_email(booking, 'management_approved')

        # Notify Event Management team by email
        send_event_management_approval_email(booking, approved_by=request.user)

        return Response(BookingSerializer(booking, context={'request': request}).data)

    @action(detail=True, methods=['patch'], url_path='reject_management', permission_classes=[IsLeadership])
    def reject_management(self, request, pk=None):
        booking = self.get_object()
        if booking.status != 'pending':
            return Response({'error': 'Only pending bookings can be rejected by MoA Management.'}, status=400)

        rejection_reason = request.data.get('rejection_reason', '')
        if not rejection_reason:
            return Response({'rejection_reason': 'A reason is required when rejecting.'}, status=400)

        old_status = booking.status
        booking.status = 'rejected'
        booking.rejection_reason = rejection_reason
        booking.save()

        # Notify Event Management Team (in-app)
        Notification.objects.create(
            role_target='event_management',
            title='Booking Rejected by MoA Management',
            message=f"Booking '{booking.event_title}' was rejected by MoA Management. Reason: {rejection_reason}",
            type='warning',
            link='#/manage-bookings'
        )

        # Notify organizer
        if booking.user:
            Notification.objects.create(
                recipient=booking.user,
                title='Booking Rejected by MoA Management',
                message=f"Your booking for '{booking.event_title}' was rejected by MoA Management. Reason: {rejection_reason}",
                type='error',
                link='#/my-bookings'
            )

        # Audit Log
        log_action(
            request.user,
            "Booking Rejected by MoA Management",
            f"Booking MOA-BKG-{booking.id} ({booking.event_title}) was rejected by MoA Management. Reason: {rejection_reason}",
            request
        )

        self._trigger_email(booking, 'management_rejected')
        send_event_management_rejection_email(booking, rejected_by=request.user)
        return Response(BookingSerializer(booking, context={'request': request}).data)

    @action(detail=True, methods=['patch'], url_path='cancel', permission_classes=[IsAuthenticated])
    def cancel(self, request, pk=None):
        booking = self.get_object()
        role = get_role(request.user)
        old_status = booking.status

        if booking.status == 'cancelled':
            return Response({'error': 'This booking is already cancelled.'}, status=400)

        # ── Permission & Business Rules ──────────────────────────────────────────
        if role == 'organizer':
            if booking.user != request.user:
                raise PermissionDenied('You can only cancel your own bookings.')
            if booking.status not in ('pending', 'reserved'):
                return Response(
                    {'error': 'Self-serve cancellation is only permitted before receiving approval from the MoA office. Once your request is approved or reaches the payment stage, please contact MoA Events Management for assistance.'},
                    status=400
                )
        elif role not in ('event_management', 'system_admin', 'leadership', 'admin_finance'):
            raise PermissionDenied('You do not have permission to cancel bookings.')

        # Capture optional reason
        reason = (request.data.get('reason') or request.data.get('rejection_reason') or '').strip()
        booking.status = 'cancelled'
        if reason:
            booking.rejection_reason = reason
        booking.save()

        # Notify the organizer
        if booking.user:
            Notification.objects.create(
                recipient=booking.user,
                title='Booking Cancelled',
                message=f"Booking MOA-BKG-{booking.id} ('{booking.event_title}') has been cancelled." + (f" Reason: {reason}" if reason else ""),
                type='warning',
                link='#/my-bookings'
            )

        # Audit Log
        actor_role_disp = role.replace('_', ' ').title() if role else 'Staff'
        log_action(
            request.user,
            "Booking Cancelled",
            f"Booking MOA-BKG-{booking.id} ({booking.event_title}) at stage '{old_status}' was cancelled by {actor_role_disp}" + (f". Reason: {reason}" if reason else "."),
            request=request
        )

        self._trigger_email(booking, 'cancelled')
        return Response(BookingSerializer(booking, context={'request': request}).data)

    @staticmethod
    def _parse_time_value(raw_time, field_name):
        if raw_time is None or raw_time == '':
            return None, None
        try:
            parts = str(raw_time).strip().split(':')
            h, m = int(parts[0]), int(parts[1])
            return time(h, m), None
        except (ValueError, IndexError):
            return None, f'Invalid {field_name} format. Expected HH:MM.'

    @staticmethod
    def _parse_daily_schedules_list(raw_schedules):
        if raw_schedules is None:
            return None
        if isinstance(raw_schedules, str):
            try:
                parsed = json.loads(raw_schedules)
                return parsed if isinstance(parsed, list) else []
            except Exception:
                return []
        return raw_schedules if isinstance(raw_schedules, list) else []

    def _synchronize_amended_schedules(
        self,
        existing_schedules,
        provided_schedules,
        target_start_date,
        target_end_date,
        target_start_time,
        target_end_time,
        explicit_start_time=False,
        explicit_end_time=False,
    ):
        """Rebuild daily_schedules for [target_start_date, target_end_date], adding new days and removing trimmed days."""
        default_st = target_start_time.strftime('%H:%M') if target_start_time else '08:30'
        default_et = target_end_time.strftime('%H:%M') if target_end_time else '17:30'

        base_list = provided_schedules if provided_schedules is not None else existing_schedules
        if not base_list:
            return []

        by_date = {}
        for item in base_list:
            if not isinstance(item, dict):
                continue
            d_str = str(item.get('date') or '')[:10]
            if not d_str:
                continue
            try:
                d_obj = datetime.strptime(d_str, '%Y-%m-%d').date()
            except ValueError:
                continue
            if target_start_date <= d_obj <= target_end_date:
                by_date[d_str] = item

        synchronized = []
        curr = target_start_date
        while curr <= target_end_date:
            c_str = curr.strftime('%Y-%m-%d')
            existing = by_date.get(c_str)
            if existing:
                all_day = bool(existing.get('allDay') or existing.get('all_day'))
                st_str = '08:30' if all_day else str(existing.get('startTime') or existing.get('start_time') or default_st)[:5]
                et_str = '17:30' if all_day else str(existing.get('endTime') or existing.get('end_time') or default_et)[:5]
                synchronized.append({
                    'date': c_str,
                    'startTime': st_str,
                    'endTime': et_str,
                    'allDay': all_day,
                })
            else:
                synchronized.append({
                    'date': c_str,
                    'startTime': default_st,
                    'endTime': default_et,
                    'allDay': False,
                })
            curr += timedelta(days=1)

        # If caller explicitly passed start/end time without passing a custom daily_schedules array,
        # keep single-day or boundary days aligned with the requested start/end times.
        if provided_schedules is None and synchronized:
            if explicit_start_time:
                if len(synchronized) == 1:
                    synchronized[0]['startTime'] = default_st
                    synchronized[0]['allDay'] = False
                else:
                    synchronized[0]['startTime'] = default_st
            if explicit_end_time:
                if len(synchronized) == 1:
                    synchronized[0]['endTime'] = default_et
                    synchronized[0]['allDay'] = False
                else:
                    synchronized[-1]['endTime'] = default_et

        return synchronized

    def _apply_date_amendment(self, request, booking):
        role = get_role(request.user)

        # ── Permission Check ──────────────────────────────────────────
        if role not in ('event_management', 'system_admin', 'leadership'):
            raise PermissionDenied('Only Event Management and System Admins can amend booking dates.')

        if booking.status in ('cancelled', 'rejected'):
            return Response({'error': f'Cannot amend dates on a {booking.status} booking.'}, status=400)

        new_start_date_str = (
            request.data.get('new_start_date')
            or request.data.get('start_date')
            or request.data.get('startDate')
        )
        new_end_date_str = (
            request.data.get('new_end_date')
            or request.data.get('end_date')
            or request.data.get('endDate')
        )
        new_start_time_str = (
            request.data.get('new_start_time')
            or request.data.get('start_time')
            or request.data.get('startTime')
        )
        new_end_time_str = (
            request.data.get('new_end_time')
            or request.data.get('end_time')
            or request.data.get('endTime')
        )
        raw_daily_schedules = (
            request.data.get('daily_schedules')
            if 'daily_schedules' in request.data
            else request.data.get('dailySchedules')
        )
        amendment_reason = (request.data.get('reason') or '').strip()

        if (
            not new_start_date_str
            and not new_end_date_str
            and not new_start_time_str
            and not new_end_time_str
            and raw_daily_schedules is None
        ):
            return Response(
                {'error': 'Please provide updated start/end dates, times, or daily schedules to amend the booking.'},
                status=400,
            )

        # Parse target dates
        target_start_date = booking.start_date
        if new_start_date_str:
            try:
                target_start_date = datetime.strptime(str(new_start_date_str), '%Y-%m-%d').date()
            except ValueError:
                return Response({'error': 'Invalid new_start_date format. Expected YYYY-MM-DD.'}, status=400)

        target_end_date = booking.end_date
        if new_end_date_str:
            try:
                target_end_date = datetime.strptime(str(new_end_date_str), '%Y-%m-%d').date()
            except ValueError:
                return Response({'error': 'Invalid new_end_date format. Expected YYYY-MM-DD.'}, status=400)

        if target_end_date < target_start_date:
            return Response(
                {'error': f'End date ({target_end_date}) cannot be before start date ({target_start_date}).'},
                status=400,
            )

        # Parse target times
        target_start_time = booking.start_time
        if new_start_time_str:
            parsed_st, err = self._parse_time_value(new_start_time_str, 'new_start_time')
            if err:
                return Response({'error': err}, status=400)
            target_start_time = parsed_st

        target_end_time = booking.end_time
        if new_end_time_str:
            parsed_et, err = self._parse_time_value(new_end_time_str, 'new_end_time')
            if err:
                return Response({'error': err}, status=400)
            target_end_time = parsed_et

        if target_end_date == target_start_date and target_start_time and target_end_time:
            if target_end_time <= target_start_time:
                return Response({'error': 'End time must be after start time.'}, status=400)

        existing_schedules = self._parse_daily_schedules_list(booking.daily_schedules) or []
        provided_schedules = self._parse_daily_schedules_list(raw_daily_schedules)

        target_daily_schedules = self._synchronize_amended_schedules(
            existing_schedules=existing_schedules,
            provided_schedules=provided_schedules,
            target_start_date=target_start_date,
            target_end_date=target_end_date,
            target_start_time=target_start_time,
            target_end_time=target_end_time,
            explicit_start_time=bool(new_start_time_str),
            explicit_end_time=bool(new_end_time_str),
        )

        # Validate per-day times in target_daily_schedules
        for ds in target_daily_schedules:
            st_val, st_err = self._parse_time_value(ds.get('startTime'), 'daily schedule startTime')
            et_val, et_err = self._parse_time_value(ds.get('endTime'), 'daily schedule endTime')
            if st_err or et_err or not st_val or not et_val:
                return Response({'error': st_err or et_err or 'Invalid daily schedule time.'}, status=400)
            if et_val <= st_val:
                return Response(
                    {'error': f"End time must be after start time on {ds.get('date')}."},
                    status=400,
                )

        # Sync top-level start_time / end_time from daily_schedules when schedules were provided explicitly
        if provided_schedules is not None and target_daily_schedules:
            if not new_start_time_str:
                parsed_first, _ = self._parse_time_value(target_daily_schedules[0].get('startTime'), 'startTime')
                if parsed_first:
                    target_start_time = parsed_first
            if not new_end_time_str:
                parsed_last, _ = self._parse_time_value(target_daily_schedules[-1].get('endTime'), 'endTime')
                if parsed_last:
                    target_end_time = parsed_last

        # Check if anything actually changed
        if (
            target_start_date == booking.start_date
            and target_end_date == booking.end_date
            and target_start_time == booking.start_time
            and target_end_time == booking.end_time
            and target_daily_schedules == existing_schedules
        ):
            return Response({'error': 'No changes detected to the booking dates or schedule.'}, status=400)

        # ── Conflict Detection ──────────────────────────────────────────
        req_intervals = self._extract_daily_intervals(
            target_start_date, target_end_date, target_start_time, target_end_time, target_daily_schedules
        )

        active_statuses = ['pending', 'management_approved', 'partial_paid', 'paid', 'approved', 'completed']
        neighbors = Booking.objects.filter(
            venue=booking.venue,
            status__in=active_statuses,
            start_date__lte=target_end_date,
            end_date__gte=target_start_date,
        ).exclude(id=booking.id)

        for neighbor in neighbors:
            nbr_intervals = self._extract_daily_intervals(
                neighbor.start_date, neighbor.end_date,
                neighbor.start_time, neighbor.end_time,
                neighbor.daily_schedules
            )
            common_dates = set(req_intervals.keys()) & set(nbr_intervals.keys())
            for d in common_dates:
                for req_st, req_et in req_intervals[d]:
                    for nbr_st, nbr_et in nbr_intervals[d]:
                        req_st_dt = datetime.combine(d, req_st)
                        req_et_dt = datetime.combine(d, req_et)
                        nbr_st_dt = datetime.combine(d, nbr_st)
                        nbr_et_dt = datetime.combine(d, nbr_et)

                        if req_st_dt < nbr_et_dt and req_et_dt > nbr_st_dt:
                            status_disp = neighbor.get_status_display()
                            return Response({
                                'error': f"Schedule conflict on {d.strftime('%Y-%m-%d')}: the requested time "
                                         f"({req_st.strftime('%H:%M')} – {req_et.strftime('%H:%M')}) overlaps with existing booking "
                                         f"'{neighbor.event_title}' ({status_disp}: {nbr_st.strftime('%H:%M')} – {nbr_et.strftime('%H:%M')})."
                            }, status=400)

        # ── Apply Date Amendment & Recalculate Pricing ──────────────────
        prev_start_date = booking.start_date
        prev_end_date = booking.end_date
        prev_start_time = booking.start_time
        prev_end_time = booking.end_time
        prev_days = max(1, (prev_end_date - prev_start_date).days + 1)
        new_days = max(1, (target_end_date - target_start_date).days + 1)
        prev_total = Decimal(str(booking.total_price or 0))

        booking.start_date = target_start_date
        booking.end_date = target_end_date
        booking.start_time = target_start_time
        booking.end_time = target_end_time
        booking.daily_schedules = target_daily_schedules

        daily_rate = (
            Decimal(str(booking.venue_daily_rate))
            if booking.venue_daily_rate and booking.venue_daily_rate > 0
            else Decimal(str(booking.venue.price or 0))
        )
        if daily_rate > 0:
            if not booking.venue_daily_rate or booking.venue_daily_rate <= 0:
                booking.venue_daily_rate = daily_rate
            if new_days != prev_days:
                price_delta = daily_rate * Decimal(new_days - prev_days)
                booking.total_price = max(Decimal('0.00'), prev_total + price_delta)

        booking.save()

        # Classify amendment direction for audit & notifications
        if new_days > prev_days:
            action_title = "Booking Dates Amended (Extended)"
            notif_title = "Booking Period Extended"
        elif new_days < prev_days:
            action_title = "Booking Dates Amended (Reduced)"
            notif_title = "Booking Period Reduced"
        else:
            action_title = "Booking Dates Amended"
            notif_title = "Booking Dates Updated"

        prev_range = f"{prev_start_date} to {prev_end_date}"
        new_range = f"{target_start_date} to {target_end_date}"
        prev_times = f"{prev_start_time.strftime('%H:%M') if prev_start_time else '08:30'}–{prev_end_time.strftime('%H:%M') if prev_end_time else '17:30'}"
        new_times = f"{target_start_time.strftime('%H:%M') if target_start_time else '08:30'}–{target_end_time.strftime('%H:%M') if target_end_time else '17:30'}"
        amend_desc = (
            f"Schedule amended from {prev_range} ({prev_times}, {prev_days} day(s)) "
            f"to {new_range} ({new_times}, {new_days} day(s))"
        )
        if booking.total_price != prev_total:
            amend_desc += f"; total updated from ETB {prev_total:.2f} to ETB {booking.total_price:.2f}"
        if amendment_reason:
            amend_desc += f". Reason: {amendment_reason}"

        log_action(
            request.user,
            action_title,
            f"MOA-BKG-{booking.id} ('{booking.event_title}'): {amend_desc}",
            request=request,
        )

        # Notification to organizer
        if booking.user:
            if target_start_date == target_end_date:
                date_summary = target_start_date.strftime('%B %d, %Y')
            else:
                date_summary = f"{target_start_date.strftime('%B %d, %Y')} – {target_end_date.strftime('%B %d, %Y')}"
            Notification.objects.create(
                recipient=booking.user,
                title=notif_title,
                message=(
                    f"Your booking MOA-BKG-{booking.id} ('{booking.event_title}') dates were updated to "
                    f"{date_summary} ({new_days} day{'s' if new_days != 1 else ''})."
                ),
                type='info',
                link='#/my-bookings',
            )

        self._trigger_email(booking, 'dates_amended')
        return Response(BookingSerializer(booking, context={'request': request}).data)

    @action(detail=True, methods=['post', 'patch'], url_path='amend_dates', permission_classes=[IsAuthenticated])
    def amend_dates(self, request, pk=None):
        booking = self.get_object()
        return self._apply_date_amendment(request, booking)

    @action(detail=True, methods=['post', 'patch'], url_path='extend', permission_classes=[IsAuthenticated])
    def extend(self, request, pk=None):
        booking = self.get_object()
        return self._apply_date_amendment(request, booking)

    @action(detail=False, methods=['get'], url_path='import_template', permission_classes=[IsAuthenticated])
    def import_template(self, request):
        if get_role(request.user) not in ('event_management', 'system_admin'):
            raise PermissionDenied('Only Event Management and System Admins can download the historical import template.')
        content = build_historical_template_workbook()
        response = HttpResponse(
            content,
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = 'attachment; filename="moa_historical_bookings_template.xlsx"'
        return response

    @action(detail=False, methods=['post'], url_path='bulk_import', permission_classes=[IsAuthenticated])
    def bulk_import(self, request):
        if get_role(request.user) not in ('event_management', 'system_admin'):
            raise PermissionDenied('Only Event Management and System Admins can import historical booking records.')

        uploaded_file = request.FILES.get('file')
        if not uploaded_file:
            return Response({'error': 'Please attach an Excel (.xlsx) or CSV (.csv) file.'}, status=400)

        import_status = (request.data.get('default_status') or 'completed').strip().lower()
        skip_conflict_raw = str(request.data.get('skip_conflict_check', 'true')).strip().lower()
        skip_conflict_check = skip_conflict_raw not in ('false', '0', 'no')
        dry_run_raw = str(request.data.get('dry_run', 'false')).strip().lower()
        dry_run = dry_run_raw in ('true', '1', 'yes')
        import_mode = (request.data.get('import_mode') or 'strict').strip().lower()
        skip_dup_raw = str(request.data.get('skip_duplicates', 'true')).strip().lower()
        skip_duplicates = skip_dup_raw not in ('false', '0', 'no')

        try:
            result = process_historical_upload(
                uploaded_file,
                import_status=import_status,
                skip_conflict_check=skip_conflict_check,
                dry_run=dry_run,
                import_mode=import_mode,
                skip_duplicates=skip_duplicates,
            )
        except ValueError as exc:
            return Response({'error': str(exc)}, status=400)

        if not dry_run:
            if result['errors'] and import_mode == 'strict':
                return Response(
                    {
                        'error': f"Import stopped: {len(result['errors'])} row(s) contain validation errors.",
                        **result,
                    },
                    status=400,
                )
            if result['created_count'] == 0:
                msg = (
                    'All parsed rows already exist in the system and were skipped as duplicates.'
                    if result.get('skipped_duplicate_count', 0) > 0
                    else 'No valid booking rows were found to import.'
                )
                return Response({'error': msg, **result}, status=400)

            log_action(
                request.user,
                'Historical Bookings Bulk Imported',
                (
                    f"Imported {result['created_count']} historical booking record(s) from "
                    f"'{getattr(uploaded_file, 'name', 'upload.xlsx')}' with status '{import_status}'"
                    + (f" (skipped {result['skipped_duplicate_count']} duplicate(s))" if result.get('skipped_duplicate_count') else '')
                    + (f" (skipped {result['skipped_error_count']} error row(s))" if result.get('skipped_error_count') else '')
                    + '.'
                ),
                request=request,
            )

        return Response(result, status=201 if (not dry_run and result['created_count'] > 0) else 200)

    @action(detail=False, methods=['get'], permission_classes=[AllowAny], url_path='track')
    def track(self, request):
        ref_id = request.query_params.get('ref_id', '')
        if str(ref_id).startswith('MOA-BKG-'):
            ref_id = str(ref_id).replace('MOA-BKG-', '')
        try:
            booking = Booking.objects.get(id=ref_id)
            return Response(BookingSerializer(booking, context={'request': request}).data)
        except (Booking.DoesNotExist, ValueError):
            return Response({'error': 'Booking not found.'}, status=404)

    @action(detail=False, methods=['patch'], permission_classes=[AllowAny], url_path='public_cancel')
    def public_cancel(self, request):
        ref_id = request.data.get('ref_id', '')
        if str(ref_id).startswith('MOA-BKG-'):
            ref_id = str(ref_id).replace('MOA-BKG-', '')
        try:
            booking = Booking.objects.get(id=ref_id)
            if booking.status not in ('pending', 'management_approved', 'partial_paid', 'paid', 'approved'):
                return Response({'error': 'Only active bookings can be cancelled.'}, status=400)

            # ── Rule: Public cancel permitted only before MoA office approval ──────
            if booking.status not in ('pending', 'reserved'):
                return Response(
                    {'error': 'Self-serve cancellation is only permitted before receiving approval from the MoA office. Once your request is approved or reaches the payment stage, please contact MoA Events Management for assistance.'},
                    status=400
                )

            booking.status = 'cancelled'
            booking.save()
            return Response(BookingSerializer(booking, context={'request': request}).data)
        except (Booking.DoesNotExist, ValueError):
            return Response({'error': 'Booking not found.'}, status=404)

    @action(detail=False, methods=['patch'], permission_classes=[AllowAny], url_path='public_edit')
    def public_edit(self, request):
        ref_id = request.data.get('ref_id', '')
        if str(ref_id).startswith('MOA-BKG-'):
            ref_id = str(ref_id).replace('MOA-BKG-', '')
        try:
            booking = Booking.objects.get(id=ref_id)
            if booking.status in ('cancelled', 'completed', 'rejected'):
                return Response({'error': 'Cannot edit this booking status.'}, status=400)
            
            booking.event_title = request.data.get('event_title', booking.event_title)
            booking.event_description = request.data.get('event_description', booking.event_description)
            booking.organizer_phone = request.data.get('organizer_phone', booking.organizer_phone)
            try:
                if 'participant_count' in request.data:
                    booking.participant_count = int(request.data['participant_count'])
            except ValueError: pass
                
            booking.save()
            return Response(BookingSerializer(booking, context={'request': request}).data)
        except (Booking.DoesNotExist, ValueError):
            return Response({'error': 'Booking not found.'}, status=404)

    @action(detail=True, methods=['patch'], url_path='acknowledge_ict', permission_classes=[IsICTOrAdmin])
    def acknowledge_ict(self, request, pk=None):
        booking = self.get_object()
        booking.ict_acknowledged = request.data.get('ict_acknowledged', True)
        if booking.ict_acknowledged:
            booking.ict_rejected = False
            booking.ict_rejection_reason = ""
        
        # Recalculate price
        booking.total_price = booking.get_adjusted_total_price()
        booking.save()
        return Response(BookingSerializer(booking, context={'request': request}).data)

    @action(detail=True, methods=['patch'], url_path='set_unavailable_services', permission_classes=[IsICTOrAdmin])
    def set_unavailable_services(self, request, pk=None):
        booking = self.get_object()
        services_ids = request.data.get('unavailable_technical_services', [])
        services = TechnicalService.objects.filter(id__in=services_ids)
        booking.unavailable_technical_services.set(services)
        
        # Recalculate price based on unavailability
        booking.total_price = booking.get_adjusted_total_price()
        booking.save()
        
        return Response(BookingSerializer(booking, context={'request': request}).data)

    @action(detail=True, methods=['patch'], url_path='set_unavailable_support_services', permission_classes=[IsCateringOrAdmin])
    def set_unavailable_support_services(self, request, pk=None):
        booking = self.get_object()
        services_ids = request.data.get('unavailable_support_services', [])
        services = SupportService.objects.filter(id__in=services_ids)
        booking.unavailable_support_services.set(services)
        
        # Recalculate price based on unavailability
        booking.total_price = booking.get_adjusted_total_price()
        booking.save()
        
        return Response(BookingSerializer(booking, context={'request': request}).data)

    def destroy(self, request, *args, **kwargs):
        """Permanently delete a booking. Restricted to system_admin only."""
        if get_role(request.user) != 'system_admin':
            raise PermissionDenied("Only System Administrators can permanently delete bookings.")

        booking = self.get_object()
        booking_id = booking.id
        booking_title = booking.event_title
        booking_venue = booking.venue.name if booking.venue else 'Unknown Venue'

        booking.delete()

        log_action(
            request.user,
            "Booking Permanently Deleted",
            f"Booking MOA-BKG-{booking_id} ('{booking_title}' @ {booking_venue}) was permanently deleted by System Admin.",
            request
        )

        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['patch'], url_path='acknowledge_catering', permission_classes=[IsCateringOrAdmin])
    def acknowledge_catering(self, request, pk=None):
        booking = self.get_object()
        booking.catering_acknowledged = request.data.get('catering_acknowledged', True)
        if booking.catering_acknowledged:
            booking.catering_rejected = False
            booking.catering_rejection_reason = ""
            
        # Recalculate price
        booking.total_price = booking.get_adjusted_total_price()
        booking.save()
        return Response(BookingSerializer(booking, context={'request': request}).data)

class SystemUserViewSet(viewsets.ModelViewSet):
    queryset           = SystemUser.objects.select_related('user').all()
    serializer_class   = SystemUserSerializer
    permission_classes = [IsSystemAdmin]
    pagination_class   = None
    filter_backends    = [filters.SearchFilter, filters.OrderingFilter]
    search_fields      = ['name', 'email', 'role']
    ordering_fields    = ['name', 'email', 'role', 'created_at']
    ordering           = ['created_at']

    def get_queryset(self):
        qs   = super().get_queryset()
        role = self.request.query_params.get('role')
        if role: qs = qs.filter(role=role)
        return qs

    def perform_create(self, serializer):
        user = serializer.save()
        log_action(
            self.request.user,
            "User Created",
            f"New user account created: {user.name} ({user.email}) with role {user.role}",
            self.request
        )

    def perform_update(self, serializer):
        user = serializer.save()
        log_action(
            self.request.user,
            "User Updated",
            f"User account updated: {user.name} ({user.email})",
            self.request
        )

    def destroy(self, request, *args, **kwargs):
        system_user  = self.get_object()
        django_user  = system_user.user

        if django_user and django_user == request.user:
            return Response({'error': 'You cannot delete your own account.'}, status=status.HTTP_400_BAD_REQUEST)

        system_user.delete()
        if django_user: django_user.delete()

        log_action(
            request.user,
            "User Deleted",
            f"User account deleted: {system_user.name} ({system_user.email})",
            request
        )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'], url_path='reset-password')
    def reset_password(self, request, pk=None):
        system_user = self.get_object()
        new_password = request.data.get('password', '')
        if len(new_password) < 8: return Response({'error': 'Password must be at least 8 characters.'}, status=400)
        if not system_user.user: return Response({'error': 'This profile has no linked login account.'}, status=400)
        system_user.user.set_password(new_password)
        system_user.user.save()
        Token.objects.filter(user=system_user.user).delete()

        log_action(
            request.user,
            "Password Reset",
            f"Administrative password reset for user: {system_user.name} ({system_user.email})",
            request
        )
        return Response({'detail': f'Password for {system_user.name} has been reset.'})

    @action(detail=True, methods=['patch'], url_path='toggle-active')
    def toggle_active(self, request, pk=None):
        system_user = self.get_object()
        if not system_user.user: return Response({'error': 'No linked login account.'}, status=400)
        if system_user.user == request.user: return Response({'error': 'You cannot deactivate your own account.'}, status=400)
        system_user.user.is_active = not system_user.user.is_active
        system_user.user.save()
        state = 'activated' if system_user.user.is_active else 'deactivated'

        log_action(
            request.user,
            "User Status Toggle",
            f"User account {state}: {system_user.name} ({system_user.email})",
            request
        )
        return Response({'detail': f'Account {state}.', 'is_active': system_user.user.is_active})

class EmailTemplateViewSet(viewsets.ModelViewSet):
    queryset = EmailTemplate.objects.all()
    serializer_class = EmailTemplateSerializer
    permission_classes = [IsSystemAdmin]

from rest_framework.pagination import PageNumberPagination

class AuditLogPagination(PageNumberPagination):
    page_size = 15

class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = AuditLog.objects.select_related('user', 'user__system_profile').all()
    serializer_class = AuditLogSerializer
    permission_classes = [IsEventManagementOrAdmin]
    filter_backends = [filters.OrderingFilter, filters.SearchFilter]
    search_fields = ['action', 'details', 'user__username', 'user__system_profile__name']
    ordering_fields = ['timestamp']
    ordering = ['-timestamp']
    pagination_class = AuditLogPagination

    def get_queryset(self):
        qs = super().get_queryset()
        date_from = self.request.query_params.get('date_from')
        date_to   = self.request.query_params.get('date_to')
        category  = self.request.query_params.get('category')

        # ── Date range ──────────────────────────────────────────────────────
        # Ethiopia is UTC+3. Timestamps are stored in UTC.
        # "2026-05-03" local = 2026-05-02 21:00 UTC (start) → 2026-05-03 20:59:59 UTC (end)
        from datetime import datetime, timedelta
        ETH_OFFSET = timedelta(hours=3)

        if date_from:
            try:
                dt = datetime.strptime(date_from, '%Y-%m-%d')
                # Start of that Ethiopian day in UTC
                qs = qs.filter(timestamp__gte=dt - ETH_OFFSET)
            except ValueError:
                pass
        if date_to:
            try:
                dt = datetime.strptime(date_to, '%Y-%m-%d')
                # End of that Ethiopian day in UTC (23:59:59 local = 20:59:59 UTC)
                qs = qs.filter(timestamp__lte=dt - ETH_OFFSET + timedelta(hours=23, minutes=59, seconds=59))
            except ValueError:
                pass

        # ── Category ────────────────────────────────────────────────────────
        if category and category != 'all':
            from django.db.models import Q
            if category == 'pricing':
                qs = qs.filter(Q(action__icontains='Price Adjustment'))
            elif category == 'override':
                qs = qs.filter(Q(action__icontains='Override'))
            elif category == 'booking':
                qs = qs.filter(Q(action__icontains='Booking'))
            elif category == 'user':
                qs = qs.filter(
                    Q(action__icontains='User') |
                    Q(action__icontains='Password')
                )
            elif category == 'system':
                qs = qs.filter(
                    Q(action__icontains='Venue Update') |
                    Q(action__icontains='Service') |
                    Q(action__icontains='System Settings')
                )

        return qs

class SystemSettingsView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        settings = SystemSettings.load()
        serializer = SystemSettingsSerializer(settings)
        return Response(serializer.data)

    def put(self, request):
        role = get_role(request.user)
        if role not in ['system_admin', 'event_management']:
            raise PermissionDenied("You do not have permission to modify system settings.")
        
        settings = SystemSettings.load()
        serializer = SystemSettingsSerializer(settings, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            log_action(request.user, "Updated System Settings", "Modified global business rules.", request)
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class UtilizationReportView(APIView):
    """Facility utilization, venue occupancy, and operational analytics report."""
    permission_classes = [IsEventManagementOrAdmin]

    def get(self, request):
        from .reports import build_utilization_report

        period = request.query_params.get('period', 'monthly')
        anchor_str = request.query_params.get('anchor_date')
        start_str = request.query_params.get('start_date')
        end_str = request.query_params.get('end_date')
        venue_id = request.query_params.get('venue_id')

        anchor_date = None
        if anchor_str:
            try:
                anchor_date = datetime.strptime(anchor_str, '%Y-%m-%d').date()
            except ValueError:
                return Response({'error': 'Invalid anchor_date format. Expected YYYY-MM-DD.'}, status=400)

        start_override = None
        end_override = None
        if start_str or end_str:
            try:
                if start_str:
                    start_override = datetime.strptime(start_str, '%Y-%m-%d').date()
                if end_str:
                    end_override = datetime.strptime(end_str, '%Y-%m-%d').date()
            except ValueError:
                return Response({'error': 'Invalid start_date/end_date format. Expected YYYY-MM-DD.'}, status=400)

            if start_override and not end_override:
                end_override = start_override
            elif end_override and not start_override:
                start_override = end_override

            if end_override < start_override:
                return Response({'error': 'end_date cannot be before start_date.'}, status=400)

        data = build_utilization_report(
            period=period,
            anchor_date=anchor_date,
            start_date_override=start_override,
            end_date_override=end_override,
            venue_id=venue_id,
        )
        return Response(data)