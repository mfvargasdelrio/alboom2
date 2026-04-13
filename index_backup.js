// alubum v1.0.6
import { registerRootComponent } from 'expo';
import React from 'react';
import { StyleSheet, Text, View, ScrollView, TouchableOpacity, Animated, Easing, RefreshControl, TextInput, Platform } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { useColorScheme } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

const ThemeContext = React.createContext({dark: false, toggle: () => {}});

function useTheme() {
  return React.useContext(ThemeContext);
}

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const HomeStackNav = createNativeStackNavigator();

const ALBUMS = [
  {id: '1', name: 'Viaje Cartagena', emoji: '🌊', photos: 128, plan: 'Free', collaborators: ['MA', 'PE', 'AN']},
  {id: '2', name: 'Ski Nevados', emoji: '🏔', photos: 64, plan: 'Premium', collaborators: ['MA', 'LU']},
  {id: '3', name: 'Evento Corporativo', emoji: '🏢', photos: 245, plan: 'Business', collaborators: ['MA', 'PE', 'AN', 'JO']},
];

function NewAlbumScreen({ navigation }) {
  const [step, setStep] = React.useState(1);
  const [name, setName] = React.useState('');
  const [preset, setPreset] = React.useState('');
  const [privacy, setPrivacy] = React.useState('privado');
  const [polygon, setPolygon] = React.useState([]);
  const [drawing, setDrawing] = React.useState(false);
  const [startDate, setStartDate] = React.useState(new Date());
  const [endDate, setEndDate] = React.useState(new Date(Date.now() + 5 * 24 * 60 * 60 * 1000));
  const [showStartDate, setShowStartDate] = React.useState(false);
  const [showStartTime, setShowStartTime] = React.useState(false);
  const [showEndDate, setShowEndDate] = React.useState(false);
  const [showEndTime, setShowEndTime] = React.useState(false);
  const DateTimePicker = require('@react-native-community/datetimepicker').default;

  const inviteLink = 'alubum.app/join/' + (name.toLowerCase().replace(/ /g, '-') || 'mi-album') + '-x7k2';

  const presets = [
    {id: 'cumple', emoji: '🎂', label: 'Cumpleanos'},
    {id: 'boda', emoji: '💍', label: 'Boda'},
    {id: 'empresa', emoji: '🏢', label: 'Empresa'},
    {id: 'viaje', emoji: '✈️', label: 'Viaje'},
    {id: 'festival', emoji: '🎪', label: 'Festival'},
    {id: 'custom', emoji: '✏️', label: 'Personalizado'},
  ];

  const SANTIAGO = {latitude: -33.4489, longitude: -70.6693, latitudeDelta: 0.05, longitudeDelta: 0.05};
  const MapView = require('react-native-maps').default;
  const { Polygon, Marker } = require('react-native-maps');

  const handleMapPress = (e) => {
    if (!drawing) return;
    setPolygon(prev => [...prev, e.nativeEvent.coordinate]);
  };

  const formatDate = (date) => date.toLocaleDateString('es-CL', {day: 'numeric', month: 'short', year: 'numeric'});
  const formatTime = (date) => date.toLocaleTimeString('es-CL', {hour: '2-digit', minute: '2-digit'});

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Nuevo album</Text>
        <Text style={styles.detailMeta}>Paso {step} de 3</Text>
      </View>
      <View style={styles.stepIndicator}>
        {[1,2,3].map(s => (
          <View key={s} style={[styles.stepDot, s === step && styles.stepDotActive, s < step && styles.stepDotDone]} />
        ))}
      </View>

      {step === 1 && (
        <View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Nombre del album</Text>
            <TextInput
              style={styles.textInput}
              placeholder="Ej: Cumpleanos de Sofia"
              placeholderTextColor="rgba(0,0,0,0.3)"
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
            />
          </View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Tipo de evento</Text>
            <View style={styles.presetGrid}>
              {presets.map(p => (
                <TouchableOpacity key={p.id} onPress={() => setPreset(p.id)} style={[styles.presetCard, preset === p.id && styles.presetCardOn]}>
                  <Text style={styles.presetEmoji}>{p.emoji}</Text>
                  <Text style={[styles.presetLabel, preset === p.id && styles.presetLabelOn]}>{p.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Privacidad</Text>
            <View style={styles.privacyRow}>
              <TouchableOpacity onPress={() => setPrivacy('privado')} style={[styles.privacyBtn, privacy === 'privado' && styles.privacyBtnOn]}>
                <Text style={[styles.privacyBtnText, privacy === 'privado' && styles.privacyBtnTextOn]}>Solo invitados</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setPrivacy('publico')} style={[styles.privacyBtn, privacy === 'publico' && styles.privacyBtnOn]}>
                <Text style={[styles.privacyBtnText, privacy === 'publico' && styles.privacyBtnTextOn]}>Publico</Text>
              </TouchableOpacity>
            </View>
          </View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Link de invitacion</Text>
            <View style={styles.inviteLinkBox}>
              <Text style={styles.inviteLinkText}>{inviteLink}</Text>
              <TouchableOpacity style={styles.inviteLinkCopy}>
                <Text style={styles.inviteLinkCopyText}>Copiar</Text>
              </TouchableOpacity>
            </View>
          </View>
          <TouchableOpacity
            style={[styles.btnPrimary, {marginBottom: 20, opacity: name.length < 2 ? 0.5 : 1}]}
            onPress={() => name.length >= 2 && setStep(2)}>
            <Text style={styles.btnText}>Siguiente: Fechas →</Text>
          </TouchableOpacity>
        </View>
      )}

      {step === 2 && (
        <View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Inicio del evento</Text>
            <View style={styles.configBlock}>
              <TouchableOpacity style={styles.configRow} onPress={() => setShowStartDate(true)}>
                <Text style={styles.configLabel}>Fecha inicio</Text>
                <Text style={styles.configVal}>{formatDate(startDate)}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.configRow, {borderBottomWidth: 0}]} onPress={() => setShowStartTime(true)}>
                <Text style={styles.configLabel}>Hora inicio</Text>
                <Text style={styles.configVal}>{formatTime(startDate)}</Text>
              </TouchableOpacity>
            </View>
          </View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Cierre del evento</Text>
            <View style={styles.configBlock}>
              <TouchableOpacity style={styles.configRow} onPress={() => setShowEndDate(true)}>
                <Text style={styles.configLabel}>Fecha cierre</Text>
                <Text style={styles.configVal}>{formatDate(endDate)}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.configRow, {borderBottomWidth: 0}]} onPress={() => setShowEndTime(true)}>
                <Text style={styles.configLabel}>Hora cierre</Text>
                <Text style={styles.configVal}>{formatTime(endDate)}</Text>
              </TouchableOpacity>
            </View>
          </View>
          <View style={styles.newAlbumSection}>
            <View style={styles.durationBadge}>
              <Text style={styles.durationText}>📅 Del {formatDate(startDate)} {formatTime(startDate)} al {formatDate(endDate)} {formatTime(endDate)}</Text>
            </View>
          </View>
          {showStartDate && (
            <DateTimePicker value={startDate} mode="date" display="default"
              onChange={(e, d) => { setShowStartDate(false); if (d) setStartDate(d); }} />
          )}
          {showStartTime && (
            <DateTimePicker value={startDate} mode="time" display="default"
              onChange={(e, d) => { setShowStartTime(false); if (d) setStartDate(d); }} />
          )}
          {showEndDate && (
            <DateTimePicker value={endDate} mode="date" display="default"
              onChange={(e, d) => { setShowEndDate(false); if (d) setEndDate(d); }} />
          )}
          {showEndTime && (
            <DateTimePicker value={endDate} mode="time" display="default"
              onChange={(e, d) => { setShowEndTime(false); if (d) setEndDate(d); }} />
          )}
          <View style={styles.actionRow}>
            <TouchableOpacity style={[styles.btnGhost, {flex: 1, marginHorizontal: 0, marginRight: 8, marginTop: 0}]} onPress={() => setStep(1)}>
              <Text style={styles.btnGhostText}>← Atras</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btnPrimary, {flex: 1, marginHorizontal: 0, marginTop: 0, marginBottom: 0}]} onPress={() => setStep(3)}>
              <Text style={styles.btnText}>Siguiente: Zona →</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {step === 3 && (
        <View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Zona geografica con poligono</Text>
            <Text style={styles.notifSettingDesc}>Toca "Dibujar" y luego toca el mapa para definir los vertices del poligono</Text>
          </View>
          <View style={styles.mapControls}>
            <TouchableOpacity
              style={[styles.mapControlBtn, drawing && styles.mapControlBtnOn]}
              onPress={() => setDrawing(!drawing)}>
              <Text style={[styles.mapControlBtnText, drawing && {color: 'white'}]}>
                {drawing ? '✏️ Dibujando...' : '✏️ Dibujar zona'}
              </Text>
            </TouchableOpacity>
            {polygon.length > 0 && (
              <TouchableOpacity style={styles.mapControlBtnClear} onPress={() => setPolygon([])}>
                <Text style={styles.mapControlBtnClearText}>✕ Borrar</Text>
              </TouchableOpacity>
            )}
          </View>
          <MapView style={styles.mapFull} initialRegion={SANTIAGO} onPress={handleMapPress}>
            {polygon.length > 2 && (
              <Polygon coordinates={polygon} fillColor="rgba(212,83,126,0.2)" strokeColor="#d4537e" strokeWidth={2} />
            )}
            {polygon.map((coord, i) => (
              <Marker key={i} coordinate={coord} pinColor="#d4537e" />
            ))}
          </MapView>
          {polygon.length > 0 && (
            <View style={styles.newAlbumSection}>
              <Text style={styles.newAlbumLabel}>{polygon.length} puntos definidos</Text>
              {polygon.length < 3 && (
                <Text style={styles.notifSettingDesc}>Necesitas al menos 3 puntos para formar un poligono</Text>
              )}
            </View>
          )}
          <View style={[styles.actionRow, {marginTop: 16}]}>
            <TouchableOpacity style={[styles.btnGhost, {flex: 1, marginHorizontal: 0, marginRight: 8, marginTop: 0}]} onPress={() => setStep(2)}>
              <Text style={styles.btnGhostText}>← Atras</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btnPrimary, {flex: 1, marginHorizontal: 0, marginTop: 0, marginBottom: 0, opacity: polygon.length < 3 ? 0.5 : 1}]}
              onPress={() => polygon.length >= 3 && navigation.goBack()}>
              <Text style={styles.btnText}>Crear album ✓</Text>
            </TouchableOpacity>
          </View>
          <View style={{height: 40}} />
        </View>
      )}
    </ScrollView>
  );
}

      {step === 3 && (
        <View>
          <View style={styles.newAlbumSection}>
            <Text style={styles.newAlbumLabel}>Zona geografica con poligono</Text>
            <Text style={styles.notifSettingDesc}>Toca "Dibujar" y luego toca el mapa para definir los vertices del poligono</Text>
          </View>
          <View style={styles.mapControls}>
            <TouchableOpacity
              style={[styles.mapControlBtn, drawing && styles.mapControlBtnOn]}
              onPress={() => setDrawing(!drawing)}>
              <Text style={[styles.mapControlBtnText, drawing && {color: 'white'}]}>
                {drawing ? '✏️ Dibujando...' : '✏️ Dibujar zona'}
              </Text>
            </TouchableOpacity>
            {polygon.length > 0 && (
              <TouchableOpacity style={styles.mapControlBtnClear} onPress={clearPolygon}>
                <Text style={styles.mapControlBtnClearText}>✕ Borrar</Text>
              </TouchableOpacity>
            )}
          </View>
          <MapView
            style={styles.mapFull}
            initialRegion={SANTIAGO}
            onPress={handleMapPress}>
            {polygon.length > 2 && (
              <Polygon
                coordinates={polygon}
                fillColor="rgba(212,83,126,0.2)"
                strokeColor="#d4537e"
                strokeWidth={2}
              />
            )}
            {polygon.map((coord, i) => (
              <Marker key={i} coordinate={coord} pinColor="#d4537e" />
            ))}
          </MapView>
          {polygon.length > 0 && (
            <View style={styles.newAlbumSection}>
              <Text style={styles.newAlbumLabel}>{polygon.length} puntos definidos</Text>
              {polygon.length < 3 && (
                <Text style={styles.notifSettingDesc}>Necesitas al menos 3 puntos para formar un poligono</Text>
              )}
            </View>
          )}
          <View style={[styles.actionRow, {marginTop: 16}]}>
            <TouchableOpacity style={[styles.btnGhost, {flex: 1, marginHorizontal: 0, marginRight: 8, marginTop: 0}]} onPress={() => setStep(2)}>
              <Text style={styles.btnGhostText}>← Atras</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btnPrimary, {flex: 1, marginHorizontal: 0, marginTop: 0, marginBottom: 0, opacity: polygon.length < 3 ? 0.5 : 1}]}
              onPress={() => polygon.length >= 3 && navigation.goBack()}>
              <Text style={styles.btnText}>Crear album ✓</Text>
            </TouchableOpacity>
          </View>
          <View style={{height: 40}} />
        </View>
      )}
    </ScrollView>
  );
}

function SkeletonPulse({ style }) {
  const anim = React.useRef(new Animated.Value(0.3)).current;
  React.useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(anim, {toValue: 1, duration: 800, easing: Easing.ease, useNativeDriver: true}),
        Animated.timing(anim, {toValue: 0.3, duration: 800, easing: Easing.ease, useNativeDriver: true}),
      ])
    ).start();
  }, []);
  return <Animated.View style={[style, {opacity: anim, backgroundColor: '#e8e4de', borderRadius: 8}]} />;
}

function HomeScreenSkeleton() {
  return (
    <ScrollView style={styles.container}>
      <View style={styles.header}>
        <SkeletonPulse style={{width: 120, height: 44, borderRadius: 8, marginBottom: 8}} />
        <SkeletonPulse style={{width: 200, height: 16, borderRadius: 6}} />
      </View>
      <View style={styles.statsRow}>
        <View style={[styles.statCard, {gap: 8}]}>
          <SkeletonPulse style={{width: 80, height: 12, borderRadius: 4}} />
          <SkeletonPulse style={{width: 50, height: 28, borderRadius: 6}} />
        </View>
        <View style={[styles.statCard, {gap: 8}]}>
          <SkeletonPulse style={{width: 80, height: 12, borderRadius: 4}} />
          <SkeletonPulse style={{width: 50, height: 28, borderRadius: 6}} />
        </View>
      </View>
      <View style={{paddingHorizontal: 20, marginBottom: 12}}>
        <SkeletonPulse style={{width: 140, height: 16, borderRadius: 4}} />
      </View>
      {[1, 2, 3].map(i => (
        <View key={i} style={[styles.albumCard, {gap: 14}]}>
          <SkeletonPulse style={{width: 48, height: 48, borderRadius: 24}} />
          <View style={{flex: 1, gap: 8}}>
            <SkeletonPulse style={{width: '70%', height: 14, borderRadius: 4}} />
            <SkeletonPulse style={{width: '40%', height: 11, borderRadius: 4}} />
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

function AlbumCardAnimated({ album, navigation }) {
  const scaleAnim = React.useRef(new Animated.Value(1)).current;

  const onPressIn = () => {
    Animated.spring(scaleAnim, {toValue: 0.97, useNativeDriver: true}).start();
  };
  const onPressOut = () => {
    Animated.spring(scaleAnim, {toValue: 1, useNativeDriver: true}).start();
  };

  return (
    <TouchableOpacity
      activeOpacity={1}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onPress={() => navigation.navigate('AlbumDetail', {album})}>
      <Animated.View style={[styles.albumCard, {transform: [{scale: scaleAnim}]}]}>
        <Text style={styles.albumEmoji}>{album.emoji}</Text>
        <View style={{flex: 1}}>
          <Text style={styles.albumName}>{album.name}</Text>
          <Text style={styles.albumMeta}>{album.photos} fotos - {album.plan}</Text>
        </View>
        <Text style={{color: '#d4537e', fontSize: 18}}>›</Text>
      </Animated.View>
    </TouchableOpacity>
  );
}

function HomeScreen({ navigation }) {
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const fadeAnim = React.useRef(new Animated.Value(0)).current;
  const slideAnim = React.useRef(new Animated.Value(30)).current;

  const animateIn = () => {
    fadeAnim.setValue(0);
    slideAnim.setValue(30);
    Animated.parallel([
      Animated.timing(fadeAnim, {toValue: 1, duration: 600, useNativeDriver: true}),
      Animated.timing(slideAnim, {toValue: 0, duration: 600, useNativeDriver: true}),
    ]).start();
  };

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(false);
      animateIn();
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
      animateIn();
    }, 1500);
  };

  if (loading) return <HomeScreenSkeleton />;

  return (
    <ScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor="#d4537e"
          colors={['#d4537e']}
        />
      }>
      <Animated.View style={[styles.header, {opacity: fadeAnim, transform: [{translateY: slideAnim}]}]}>
        <Text style={styles.logo}>alubum</Text>
        <Text style={styles.tagline}>Albums compartidos inteligentes</Text>
      </Animated.View>
      <Animated.View style={[styles.statsRow, {opacity: fadeAnim}]}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Mis albumes</Text>
          <Text style={styles.statVal}>4</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Fotos subidas</Text>
          <Text style={styles.statVal}>437</Text>
        </View>
      </Animated.View>
      <Animated.View style={{opacity: fadeAnim, transform: [{translateY: slideAnim}]}}>
        <Text style={styles.sectionTitle}>Albumes recientes</Text>
        {ALBUMS.map(album => (
          <AlbumCardAnimated key={album.id} album={album} navigation={navigation} />
        ))}
      </Animated.View>
      <TouchableOpacity style={styles.btnPrimary} onPress={() => navigation.navigate('NewAlbum')}>
        <Text style={styles.btnText}>+ Crear nuevo album</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function AlbumDetailScreen({ route, navigation }) {
  const { album } = route.params;
  const photoEmojis = ['🌊','🏖','🌅','🐚','🌴','🦀','🍹','🌺','🏄','🎉','🌞','🎵'];
  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
  <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
    <Text style={styles.backText}>Volver</Text>
  </TouchableOpacity>
  <Text style={styles.detailTitle}>{album.name}</Text>
  <Text style={styles.detailMeta}>{album.photos} fotos - {album.collaborators.length} colaboradores</Text>
  <TouchableOpacity onPress={() => navigation.navigate('AlbumStats', {album})} style={styles.statsLink}>
    <Text style={styles.statsLinkText}>Ver estadisticas →</Text>
  </TouchableOpacity>
</View>
      <View style={styles.photoGrid}>
        {photoEmojis.map((emoji, i) => (
          <TouchableOpacity key={i} style={styles.photoCell} onPress={() => navigation.navigate('PhotoDetail', {emoji})}>
  <Text style={{fontSize: 28}}>{emoji}</Text>
</TouchableOpacity>
        ))}
      </View>
      <Text style={styles.sectionTitle}>Colaboradores</Text>
      <View style={styles.collaboratorsRow}>
        {album.collaborators.map((initials, i) => (
          <View key={i} style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
        ))}
        <TouchableOpacity style={[styles.avatar, styles.avatarAdd]} onPress={() => navigation.navigate('Invite')}>
  <Text style={styles.avatarAddText}>+</Text>
</TouchableOpacity>
      </View>
      <View style={styles.actionRow}>
        <TouchableOpacity style={styles.btnGhost} onPress={() => navigation.navigate('ShareAlbum', {album})}>
  <Text style={styles.btnGhostText}>Compartir link</Text>
</TouchableOpacity>
        <TouchableOpacity style={[styles.btnPrimary, {flex: 1, marginHorizontal: 0, marginLeft: 8}]}>
          <Text style={styles.btnText}>+ Agregar fotos</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function HomeStack() {
  return (
    <HomeStackNav.Navigator screenOptions={{headerShown: false, animation: 'slide_from_right'}}>
      <HomeStackNav.Screen name="HomeMain" component={HomeScreen} />
      <HomeStackNav.Screen name="AlbumDetail" component={AlbumDetailScreen} />
      <HomeStackNav.Screen name="NewAlbum" component={NewAlbumScreen} />
      <HomeStackNav.Screen name="PhotoDetail" component={PhotoDetailScreen} />
      <HomeStackNav.Screen name="NotifSettings" component={NotifSettingsScreen} />
      <HomeStackNav.Screen name="Invite" component={InviteScreen} />
      <HomeStackNav.Screen name="EditProfile" component={EditProfileScreen} />
      <HomeStackNav.Screen name="ShareAlbum" component={ShareAlbumScreen} />
      <HomeStackNav.Screen name="AlbumStats" component={AlbumStatsScreen} />
    </HomeStackNav.Navigator>
  );
}

function MapScreen() {
  const [activeFilter, setActiveFilter] = React.useState('Radio 5 km');
  const filters = ['Radio 5 km', 'Poligono', '30 dias'];
  return (
    <ScrollView style={styles.container}>
      <View style={styles.uploadHeader}>
        <Text style={styles.uploadTitle}>Mapa geo</Text>
      </View>
      <View style={styles.mapArea}>
        <View style={styles.mapGrid} />
        <View style={[styles.mapPin, {left: '25%', top: '20%'}]}>
          <View style={styles.pinBubble}><Text style={styles.pinText}>Cartagena 128</Text></View>
          <View style={styles.pinDot} />
        </View>
        <View style={[styles.mapPin, {left: '55%', top: '45%'}]}>
          <View style={styles.pinBubble}><Text style={styles.pinText}>Evento Corp 245</Text></View>
          <View style={styles.pinDot} />
        </View>
        <View style={[styles.mapPin, {left: '70%', top: '65%'}]}>
          <View style={styles.pinBubble}><Text style={styles.pinText}>Ski 64</Text></View>
          <View style={[styles.pinDot, {backgroundColor: '#c9893a'}]} />
        </View>
      </View>
      <View style={styles.filterRow}>
        {filters.map(f => (
          <TouchableOpacity key={f} onPress={() => setActiveFilter(f)} style={[styles.filterChip, activeFilter === f && styles.filterChipOn]}>
            <Text style={[styles.filterChipText, activeFilter === f && styles.filterChipTextOn]}>{f}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.statsRow}>
        <View style={styles.statCard}><Text style={styles.statLabel}>Fotos geo</Text><Text style={styles.statVal}>437</Text></View>
        <View style={styles.statCard}><Text style={styles.statLabel}>Lugares</Text><Text style={styles.statVal}>8</Text></View>
      </View>
    </ScrollView>
  );
}

function UploadScreen() {
  const [useTime, setUseTime] = React.useState(true);
  const [useGeo, setUseGeo] = React.useState(true);
  const [uploading, setUploading] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [location, setLocation] = React.useState(null);
  const [geoStatus, setGeoStatus] = React.useState('Sin ubicacion');
  const [inZone, setInZone] = React.useState(null);

  const ALBUM_LAT = -33.4489;
  const ALBUM_LON = -70.6693;
  const ALBUM_RADIUS_KM = 50;

  const getDistance = (lat1, lon1, lat2, lon2) => {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon/2) * Math.sin(dLon/2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  };

  const requestLocation = () => {
    setGeoStatus('Obteniendo ubicacion...');
    setTimeout(() => {
      const latitude = -33.4489 + (Math.random() - 0.5) * 0.1;
      const longitude = -70.6693 + (Math.random() - 0.5) * 0.1;
      setLocation({latitude, longitude});
      const dist = getDistance(latitude, longitude, ALBUM_LAT, ALBUM_LON);
      const inside = dist <= ALBUM_RADIUS_KM;
      setInZone(inside);
      setGeoStatus(inside
        ? 'Dentro de la zona ✓'
        : 'Fuera de zona (' + Math.round(dist) + ' km)');
    }, 1500);
  };

  const simulate = () => {
    setUploading(true);
    setProgress(0);
    let p = 0;
    const iv = setInterval(() => {
      p += Math.random() * 15;
      if (p >= 100) { p = 100; clearInterval(iv); setTimeout(() => setUploading(false), 1500); }
      setProgress(Math.round(p));
    }, 200);
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.uploadHeader}><Text style={styles.uploadTitle}>Subida automatica</Text></View>
      <View style={styles.configBlock}>
        <View style={styles.configRow}><Text style={styles.configLabel}>Album destino</Text><Text style={styles.configVal}>Viaje Cartagena</Text></View>
        <View style={styles.configRow}><Text style={styles.configLabel}>Fecha</Text><Text style={styles.configVal}>15 - 20 mar 2026</Text></View>
        <View style={[styles.configRow, {opacity: useTime ? 1 : 0.4}]}><Text style={styles.configLabel}>Horario</Text><Text style={styles.configVal}>{useTime ? '08:00 - 22:00' : 'Sin limite'}</Text></View>
        <View style={styles.configRow}>
          <Text style={styles.configLabel}>Activar horario</Text>
          <TouchableOpacity onPress={() => setUseTime(!useTime)} style={[styles.toggle, useTime && styles.toggleOn]}>
            <View style={[styles.toggleThumb, useTime && styles.toggleThumbOn]} />
          </TouchableOpacity>
        </View>
        <View style={[styles.configRow, {opacity: useGeo ? 1 : 0.4}]}><Text style={styles.configLabel}>Zona geo</Text><Text style={styles.configVal}>{useGeo ? '50 km Santiago' : 'Sin limite'}</Text></View>
        <View style={[styles.configRow, {borderBottomWidth: 0}]}>
          <Text style={styles.configLabel}>Activar zona</Text>
          <TouchableOpacity onPress={() => setUseGeo(!useGeo)} style={[styles.toggle, useGeo && styles.toggleOn]}>
            <View style={[styles.toggleThumb, useGeo && styles.toggleThumbOn]} />
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.geoCard}>
        <View style={styles.geoCardHeader}>
          <Text style={styles.geoCardTitle}>Mi ubicacion actual</Text>
          <TouchableOpacity style={styles.geoCardBtn} onPress={requestLocation}>
            <Text style={styles.geoCardBtnText}>Actualizar GPS</Text>
          </TouchableOpacity>
        </View>
        <View style={[styles.geoStatusBadge, {backgroundColor: inZone === true ? '#eaf3de' : inZone === false ? '#fbeaf0' : '#f2efe9'}]}>
          <Text style={[styles.geoStatusText, {color: inZone === true ? '#3B6D11' : inZone === false ? '#d4537e' : 'rgba(0,0,0,0.4)'}]}>
            {geoStatus}
          </Text>
        </View>
        {location && (
          <View style={styles.geoCoords}>
            <Text style={styles.geoCoordsText}>Lat: {location.latitude.toFixed(5)}</Text>
            <Text style={styles.geoCoordsText}>Lon: {location.longitude.toFixed(5)}</Text>
          </View>
        )}
      </View>
      {uploading && (
        <View style={styles.progressWrap}>
          <View style={styles.progressBg}><View style={[styles.progressFill, {width: progress + '%'}]} /></View>
          <Text style={styles.progressLabel}>{progress < 100 ? 'Subiendo ' + progress + '%' : 'Completado'}</Text>
        </View>
      )}
      <TouchableOpacity style={styles.btnPrimary} onPress={simulate}><Text style={styles.btnText}>Iniciar subida automatica</Text></TouchableOpacity>
      <Text style={styles.recentTitle}>Subidas recientes</Text>
      <View style={styles.recentItem}>
        <Text style={styles.recentEmoji}>🌊</Text>
        <View style={{flex: 1}}><Text style={styles.recentName}>IMG_4821.jpg</Text><Text style={styles.recentMeta}>GPS Playa Cartagena 2.4 MB</Text></View>
        <Text style={styles.recentOk}>OK</Text>
      </View>
      <View style={styles.recentItem}>
        <Text style={styles.recentEmoji}>🎉</Text>
        <View style={{flex: 1}}><Text style={styles.recentName}>VID_0042.mp4</Text><Text style={styles.recentMeta}>Sin GPS Fuera de horario</Text></View>
        <Text style={styles.recentWarn}>Omitida</Text>
      </View>
    </ScrollView>
  );
}

function PlansScreen() {
  return (
    <ScrollView style={styles.container}>
      <Text style={styles.plansTitle}>Planes</Text>
      <View style={styles.planCard}>
        <Text style={styles.planTier}>Free</Text>
        <Text style={styles.planPrice}>$0</Text>
        <Text style={styles.planDesc}>5 GB 3 albumes Radio basico</Text>
        <TouchableOpacity style={styles.btnGhost}><Text style={styles.btnGhostText}>Plan actual</Text></TouchableOpacity>
      </View>
      <View style={[styles.planCard, styles.planFeatured]}>
        <Text style={styles.planPopular}>Mas popular</Text>
        <Text style={styles.planTier}>Personal</Text>
        <Text style={styles.planPrice}>$4.990</Text>
        <Text style={styles.planDesc}>50 GB Ilimitados Poligono Offline</Text>
        <TouchableOpacity style={styles.btnPrimary}><Text style={styles.btnText}>Comenzar ahora</Text></TouchableOpacity>
      </View>
      <View style={styles.planCard}>
        <Text style={styles.planTier}>Business</Text>
        <Text style={styles.planPrice}>$19.990</Text>
        <Text style={styles.planDesc}>500 GB Backoffice Branding propio</Text>
        <TouchableOpacity style={styles.btnGhost}><Text style={styles.btnGhostText}>Contactar ventas</Text></TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function PhotoDetailScreen({ route, navigation }) {
  const { emoji } = route.params;
  const [comment, setComment] = React.useState('');
  const comments = [
    {id: '1', initials: 'PE', name: 'Pedro', text: 'Que foto mas increible!', time: '5 min'},
    {id: '2', initials: 'AN', name: 'Ana', text: 'Me encanta este lugar', time: '12 min'},
    {id: '3', initials: 'MA', name: 'Maria', text: 'Recuerdo perfecto', time: '1 h'},
  ];
  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Foto</Text>
      </View>
      <View style={styles.photoDetailBig}>
        <Text style={styles.photoDetailEmoji}>{emoji}</Text>
      </View>
      <View style={styles.photoDetailActions}>
        <TouchableOpacity style={styles.photoActionBtn}>
          <Text style={styles.photoActionEmoji}>❤️</Text>
          <Text style={styles.photoActionText}>24</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.photoActionBtn}>
          <Text style={styles.photoActionEmoji}>💬</Text>
          <Text style={styles.photoActionText}>3</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.photoActionBtn}>
          <Text style={styles.photoActionEmoji}>⬇️</Text>
          <Text style={styles.photoActionText}>Guardar</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.photoActionBtn}>
          <Text style={styles.photoActionEmoji}>↗️</Text>
          <Text style={styles.photoActionText}>Compartir</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.sectionTitle}>Comentarios</Text>
      {comments.map(c => (
        <View key={c.id} style={styles.commentItem}>
          <View style={styles.commentAvatar}>
            <Text style={styles.commentAvatarText}>{c.initials}</Text>
          </View>
          <View style={{flex: 1}}>
            <View style={styles.commentBubble}>
              <Text style={styles.commentName}>{c.name}</Text>
              <Text style={styles.commentText}>{c.text}</Text>
            </View>
            <Text style={styles.commentTime}>{c.time}</Text>
          </View>
        </View>
      ))}
      <View style={styles.commentInputRow}>
        <View style={styles.commentAvatar}>
          <Text style={styles.commentAvatarText}>MA</Text>
        </View>
        <View style={styles.commentInputBox}>
          <Text style={styles.searchPlaceholder}>{comment || 'Agregar comentario...'}</Text>
        </View>
        <TouchableOpacity style={styles.commentSendBtn}>
          <Text style={{color: 'white', fontSize: 14, fontWeight: '500'}}>›</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function AlbumStatsScreen({ route, navigation }) {
  const { album } = route.params;
  const fadeAnim = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    Animated.timing(fadeAnim, {toValue: 1, duration: 600, useNativeDriver: true}).start();
  }, []);

  const weekData = [40, 65, 28, 90, 55, 72, 48];
  const days = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  const maxVal = Math.max(...weekData);

  const topContributors = [
    {initials: 'MA', name: 'Maria', photos: 89, color: '#fbeaf0', textColor: '#d4537e'},
    {initials: 'PE', name: 'Pedro', photos: 64, color: '#e6f1fb', textColor: '#185FA5'},
    {initials: 'AN', name: 'Ana', photos: 48, color: '#eaf3de', textColor: '#3B6D11'},
    {initials: 'JO', name: 'Jorge', photos: 32, color: '#faeeda', textColor: '#854F0B'},
  ];

  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Estadisticas</Text>
        <Text style={styles.detailMeta}>{album.name}</Text>
      </View>
      <Animated.View style={{opacity: fadeAnim}}>
        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Total fotos</Text>
            <Text style={styles.statVal}>{album.photos}</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Colaboradores</Text>
            <Text style={styles.statVal}>{album.collaborators.length}</Text>
          </View>
        </View>
        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Esta semana</Text>
            <Text style={styles.statVal}>24</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Comentarios</Text>
            <Text style={styles.statVal}>18</Text>
          </View>
        </View>
        <View style={styles.newAlbumSection}>
          <Text style={styles.newAlbumLabel}>Fotos por dia esta semana</Text>
          <View style={styles.chartWrap}>
            <View style={styles.chartBars}>
              {weekData.map((val, i) => (
                <View key={i} style={styles.chartBarWrap}>
                  <Text style={styles.chartVal}>{val}</Text>
                  <View style={styles.chartBarBg}>
                    <View style={[styles.chartBarFill, {height: (val / maxVal) * 100 + '%'}]} />
                  </View>
                  <Text style={styles.chartDay}>{days[i]}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
        <View style={styles.newAlbumSection}>
          <Text style={styles.newAlbumLabel}>Top colaboradores</Text>
          {topContributors.map((c, i) => (
            <View key={i} style={styles.statsContrib}>
              <View style={[styles.statsContribAvatar, {backgroundColor: c.color}]}>
                <Text style={[styles.statsContribAvatarText, {color: c.textColor}]}>{c.initials}</Text>
              </View>
              <View style={{flex: 1}}>
                <View style={styles.statsContribHeader}>
                  <Text style={styles.statsContribName}>{c.name}</Text>
                  <Text style={styles.statsContribCount}>{c.photos} fotos</Text>
                </View>
                <View style={styles.statsContribBarBg}>
                  <View style={[styles.statsContribBarFill, {width: (c.photos / topContributors[0].photos * 100) + '%', backgroundColor: c.textColor}]} />
                </View>
              </View>
            </View>
          ))}
        </View>
        <View style={styles.newAlbumSection}>
          <Text style={styles.newAlbumLabel}>Resumen del album</Text>
          <View style={styles.configBlock}>
            <View style={styles.configRow}>
              <Text style={styles.configLabel}>Creado</Text>
              <Text style={styles.configVal}>15 ene 2026</Text>
            </View>
            <View style={styles.configRow}>
              <Text style={styles.configLabel}>Ultima foto</Text>
              <Text style={styles.configVal}>Hoy 09:41</Text>
            </View>
            <View style={styles.configRow}>
              <Text style={styles.configLabel}>Almacenamiento</Text>
              <Text style={styles.configVal}>1.2 GB</Text>
            </View>
            <View style={[styles.configRow, {borderBottomWidth: 0}]}>
              <Text style={styles.configLabel}>Plan</Text>
              <Text style={[styles.configVal, {color: '#d4537e'}]}>{album.plan}</Text>
            </View>
          </View>
        </View>
      </Animated.View>
    </ScrollView>
  );
}

function ShareAlbumScreen({ route, navigation }) {
  const { album } = route.params;
  const [isPublic, setIsPublic] = React.useState(false);
  const [linkCopied, setLinkCopied] = React.useState(false);
  const link = 'alubum.app/album/viaje-cartagena-x7k2';

  const copyLink = () => {
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Compartir album</Text>
        <Text style={styles.detailMeta}>{album.name}</Text>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Visibilidad del album</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Album publico</Text>
              <Text style={styles.notifSettingDesc}>Cualquier persona con el link puede ver las fotos</Text>
            </View>
            <TouchableOpacity onPress={() => setIsPublic(!isPublic)} style={[styles.toggle, isPublic && styles.toggleOn]}>
              <View style={[styles.toggleThumb, isPublic && styles.toggleThumbOn]} />
            </TouchableOpacity>
          </View>
        </View>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Link del album</Text>
        <View style={[styles.inviteLinkBox, {marginBottom: 10}]}>
          <Text style={[styles.inviteLinkText, {opacity: isPublic ? 1 : 0.4}]}>{link}</Text>
          <TouchableOpacity style={[styles.inviteLinkCopy, {opacity: isPublic ? 1 : 0.4}]} onPress={copyLink}>
            <Text style={styles.inviteLinkCopyText}>{linkCopied ? 'Copiado!' : 'Copiar'}</Text>
          </TouchableOpacity>
        </View>
        {!isPublic && (
          <View style={styles.shareWarning}>
            <Text style={styles.shareWarningText}>Activa el album publico para generar el link</Text>
          </View>
        )}
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Compartir via</Text>
        <View style={styles.shareGrid}>
          {[
            {emoji: '💬', label: 'WhatsApp'},
            {emoji: '📧', label: 'Email'},
            {emoji: '📱', label: 'SMS'},
            {emoji: '🔗', label: 'Copiar link'},
          ].map(s => (
            <TouchableOpacity key={s.label} style={styles.shareOption}>
              <View style={styles.shareOptionIcon}>
                <Text style={{fontSize: 24}}>{s.emoji}</Text>
              </View>
              <Text style={styles.shareOptionLabel}>{s.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Configuracion de acceso</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <Text style={styles.configLabel}>Pueden ver fotos</Text>
            <Text style={styles.configVal}>Todos</Text>
          </View>
          <View style={styles.configRow}>
            <Text style={styles.configLabel}>Pueden subir fotos</Text>
            <Text style={styles.configVal}>Solo invitados</Text>
          </View>
          <View style={[styles.configRow, {borderBottomWidth: 0}]}>
            <Text style={styles.configLabel}>Pueden comentar</Text>
            <Text style={styles.configVal}>Solo invitados</Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

function EditProfileScreen({ navigation }) {
  const [name, setName] = React.useState('Maria Vargas');
  const [email, setEmail] = React.useState('maria@email.com');
  const [bio, setBio] = React.useState('');

  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Editar perfil</Text>
      </View>
      <View style={styles.editAvatarWrap}>
        <View style={styles.editAvatar}>
          <Text style={styles.editAvatarText}>MA</Text>
        </View>
        <TouchableOpacity style={styles.editAvatarBtn}>
          <Text style={styles.editAvatarBtnText}>Cambiar foto</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Nombre completo</Text>
        <View style={[styles.inputField, {backgroundColor: '#ffffff'}]}>
          <Text style={[styles.inputPlaceholder, {color: '#1a1917'}]}>{name}</Text>
        </View>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Email</Text>
        <View style={[styles.inputField, {backgroundColor: '#ffffff'}]}>
          <Text style={[styles.inputPlaceholder, {color: '#1a1917'}]}>{email}</Text>
        </View>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Bio (opcional)</Text>
        <View style={[styles.inputField, {backgroundColor: '#ffffff', minHeight: 80}]}>
          <Text style={styles.inputPlaceholder}>{bio || 'Cuentanos algo sobre ti...'}</Text>
        </View>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Plan actual</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <Text style={styles.configLabel}>Plan</Text>
            <Text style={styles.configVal}>Free</Text>
          </View>
          <View style={[styles.configRow, {borderBottomWidth: 0}]}>
            <Text style={styles.configLabel}>Almacenamiento</Text>
            <Text style={styles.configVal}>2.1 GB / 5 GB</Text>
          </View>
        </View>
        <TouchableOpacity style={[styles.btnPrimary, {marginHorizontal: 0, marginTop: 10}]}>
          <Text style={styles.btnText}>Ampliar a Premium</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>Seguridad</Text>
        <View style={styles.configBlock}>
          <TouchableOpacity style={styles.configRow}>
            <Text style={styles.configLabel}>Cambiar contrasena</Text>
            <Text style={{color: '#d4537e', fontSize: 16}}>›</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.configRow, {borderBottomWidth: 0}]}>
            <Text style={styles.configLabel}>Verificacion en dos pasos</Text>
            <Text style={{color: '#d4537e', fontSize: 16}}>›</Text>
          </TouchableOpacity>
        </View>
      </View>
      <TouchableOpacity style={[styles.btnPrimary, {marginBottom: 20}]} onPress={() => navigation.goBack()}>
        <Text style={styles.btnText}>Guardar cambios</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.btnGhost, {marginBottom: 40, borderColor: 'rgba(200,50,50,0.3)'}]}>
        <Text style={[styles.btnGhostText, {color: 'rgba(200,50,50,0.6)'}]}>Eliminar cuenta</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function InviteScreen({ navigation }) {
  const [search, setSearch] = React.useState('');
  const [invited, setInvited] = React.useState([]);

  const contacts = [
    {id: '1', initials: 'PE', name: 'Pedro Gonzalez', email: 'pedro@email.com'},
    {id: '2', initials: 'AN', name: 'Ana Martinez', email: 'ana@email.com'},
    {id: '3', initials: 'LU', name: 'Luis Perez', email: 'luis@email.com'},
    {id: '4', initials: 'CA', name: 'Carolina Silva', email: 'carolina@email.com'},
    {id: '5', initials: 'JO', name: 'Jorge Ramirez', email: 'jorge@email.com'},
    {id: '6', initials: 'SO', name: 'Sofia Torres', email: 'sofia@email.com'},
  ];

  const filtered = contacts.filter(c =>
    search === '' ||
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.email.toLowerCase().includes(search.toLowerCase())
  );

  const toggleInvite = (id) => {
    setInvited(prev =>
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Invitar colaboradores</Text>
        <Text style={styles.detailMeta}>Busca personas para agregar al album</Text>
      </View>
      <View style={styles.inviteSearchBox}>
        <Text style={styles.searchIcon}>🔍</Text>
        <View style={{flex: 1}}>
          <Text style={styles.searchPlaceholder}>{search || 'Buscar por nombre o email...'}</Text>
        </View>
      </View>
      {invited.length > 0 && (
        <View style={styles.invitedWrap}>
          <Text style={styles.newAlbumLabel}>Seleccionados ({invited.length})</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.invitedRow}>
            {invited.map(id => {
              const c = contacts.find(x => x.id === id);
              return (
                <TouchableOpacity key={id} onPress={() => toggleInvite(id)} style={styles.invitedChip}>
                  <View style={styles.invitedChipAvatar}>
                    <Text style={styles.invitedChipAvatarText}>{c.initials}</Text>
                  </View>
                  <Text style={styles.invitedChipName}>{c.name.split(' ')[0]}</Text>
                  <Text style={styles.invitedChipX}>✕</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>
          {search !== '' ? filtered.length + ' resultados' : 'Contactos sugeridos'}
        </Text>
        {filtered.map(c => (
          <TouchableOpacity key={c.id} style={styles.inviteContact} onPress={() => toggleInvite(c.id)}>
            <View style={[styles.inviteAvatar, invited.includes(c.id) && styles.inviteAvatarOn]}>
              <Text style={[styles.inviteAvatarText, invited.includes(c.id) && {color: 'white'}]}>{c.initials}</Text>
            </View>
            <View style={{flex: 1}}>
              <Text style={styles.searchResultName}>{c.name}</Text>
              <Text style={styles.searchResultMeta}>{c.email}</Text>
            </View>
            <View style={[styles.inviteCheck, invited.includes(c.id) && styles.inviteCheckOn]}>
              {invited.includes(c.id) && <Text style={{color: 'white', fontSize: 12}}>✓</Text>}
            </View>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>O invita por link</Text>
        <View style={styles.inviteLinkBox}>
          <Text style={styles.inviteLinkText}>alubum.app/join/viaje-cartagena-x7k2</Text>
          <TouchableOpacity style={styles.inviteLinkCopy}>
            <Text style={styles.inviteLinkCopyText}>Copiar</Text>
          </TouchableOpacity>
        </View>
      </View>
      {invited.length > 0 && (
        <TouchableOpacity style={[styles.btnPrimary, {marginBottom: 40}]}>
          <Text style={styles.btnText}>Enviar invitacion a {invited.length} persona{invited.length > 1 ? 's' : ''}</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

function NotifSettingsScreen({ navigation }) {
  const [pushEnabled, setPushEnabled] = React.useState(true);
  const [newPhotos, setNewPhotos] = React.useState(true);
  const [comments, setComments] = React.useState(true);
  const [collaborators, setCollaborators] = React.useState(true);
  const [geoNearby, setGeoNearby] = React.useState(false);
  const [weeklySummary, setWeeklySummary] = React.useState(true);
  const [emailDigest, setEmailDigest] = React.useState(false);

  const Toggle = ({value, onPress}) => (
    <TouchableOpacity onPress={onPress} style={[styles.toggle, value && styles.toggleOn]}>
      <View style={[styles.toggleThumb, value && styles.toggleThumbOn]} />
    </TouchableOpacity>
  );

  return (
    <ScrollView style={styles.container}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>Volver</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>Notificaciones</Text>
        <Text style={styles.detailMeta}>Configura que avisos quieres recibir</Text>
      </View>
      <View style={styles.notifSettingSection}>
        <Text style={styles.notifSettingTitle}>General</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Notificaciones push</Text>
              <Text style={styles.notifSettingDesc}>Recibir avisos en tu telefono</Text>
            </View>
            <Toggle value={pushEnabled} onPress={() => setPushEnabled(!pushEnabled)} />
          </View>
        </View>
      </View>
      <View style={[styles.notifSettingSection, {opacity: pushEnabled ? 1 : 0.4}]}>
        <Text style={styles.notifSettingTitle}>Actividad en albumes</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Nuevas fotos</Text>
              <Text style={styles.notifSettingDesc}>Cuando alguien sube fotos</Text>
            </View>
            <Toggle value={newPhotos} onPress={() => pushEnabled && setNewPhotos(!newPhotos)} />
          </View>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Comentarios</Text>
              <Text style={styles.notifSettingDesc}>Cuando comentan tus fotos</Text>
            </View>
            <Toggle value={comments} onPress={() => pushEnabled && setComments(!comments)} />
          </View>
          <View style={[styles.configRow, {borderBottomWidth: 0}]}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Nuevos colaboradores</Text>
              <Text style={styles.notifSettingDesc}>Cuando alguien se une</Text>
            </View>
            <Toggle value={collaborators} onPress={() => pushEnabled && setCollaborators(!collaborators)} />
          </View>
        </View>
      </View>
      <View style={[styles.notifSettingSection, {opacity: pushEnabled ? 1 : 0.4}]}>
        <Text style={styles.notifSettingTitle}>Geolocalización</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Fotos cerca tuyo</Text>
              <Text style={styles.notifSettingDesc}>Cuando hay fotos a menos de 500 m · Premium</Text>
            </View>
            <Toggle value={geoNearby} onPress={() => pushEnabled && setGeoNearby(!geoNearby)} />
          </View>
        </View>
      </View>
      <View style={styles.notifSettingSection}>
        <Text style={styles.notifSettingTitle}>Resúmenes</Text>
        <View style={styles.configBlock}>
          <View style={styles.configRow}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Resumen semanal</Text>
              <Text style={styles.notifSettingDesc}>Un resumen cada domingo</Text>
            </View>
            <Toggle value={weeklySummary} onPress={() => setWeeklySummary(!weeklySummary)} />
          </View>
          <View style={[styles.configRow, {borderBottomWidth: 0}]}>
            <View style={{flex: 1}}>
              <Text style={styles.configVal}>Digest por email</Text>
              <Text style={styles.notifSettingDesc}>Resumen mensual por correo</Text>
            </View>
            <Toggle value={emailDigest} onPress={() => setEmailDigest(!emailDigest)} />
          </View>
        </View>
      </View>
      <TouchableOpacity style={[styles.btnPrimary, {marginBottom: 40}]}>
        <Text style={styles.btnText}>Guardar configuracion</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function SearchScreen() {
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState('todos');
  const filters = ['todos', 'fotos', 'viajes', 'eventos'];

  const allAlbums = [
    {id: '1', name: 'Viaje Cartagena', emoji: '🌊', photos: 128, plan: 'Free', date: 'Mar 2026'},
    {id: '2', name: 'Ski Nevados', emoji: '🏔', photos: 64, plan: 'Premium', date: 'Feb 2026'},
    {id: '3', name: 'Evento Corporativo', emoji: '🏢', photos: 245, plan: 'Business', date: 'Ene 2026'},
    {id: '4', name: 'Cumpleanos Sofia', emoji: '🎂', photos: 32, plan: 'Free', date: 'Mar 2026'},
    {id: '5', name: 'Boda Maria y Juan', emoji: '💍', photos: 412, plan: 'Premium', date: 'Dic 2025'},
    {id: '6', name: 'Festival Primavera', emoji: '🎪', photos: 89, plan: 'Free', date: 'Nov 2025'},
  ];

  const filtered = allAlbums.filter(a =>
    query === '' || a.name.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.uploadHeader}>
        <Text style={styles.uploadTitle}>Buscar</Text>
      </View>
      <View style={styles.searchBox}>
        <Text style={styles.searchIcon}>🔍</Text>
        <View style={styles.searchInputWrap}>
          <Text style={styles.searchPlaceholder}>{query || 'Buscar albumes, fotos, eventos...'}</Text>
        </View>
        {query !== '' && (
          <TouchableOpacity onPress={() => setQuery('')}>
            <Text style={{fontSize: 16, color: 'rgba(0,0,0,0.3)'}}>✕</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.filterRow}>
        {filters.map(f => (
          <TouchableOpacity key={f} onPress={() => setActive(f)} style={[styles.filterChip, active === f && styles.filterChipOn]}>
            <Text style={[styles.filterChipText, active === f && styles.filterChipTextOn]}>
              {f.charAt(0).toUpperCase() + f.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {query === '' && (
        <View style={styles.newAlbumSection}>
          <Text style={styles.newAlbumLabel}>Busquedas recientes</Text>
          {['Cartagena', 'Boda', 'Ski'].map(r => (
            <TouchableOpacity key={r} onPress={() => setQuery(r)} style={styles.recentSearch}>
              <Text style={{fontSize: 16, color: 'rgba(0,0,0,0.3)'}}>🕐</Text>
              <Text style={styles.recentSearchText}>{r}</Text>
              <Text style={{fontSize: 14, color: 'rgba(0,0,0,0.2)'}}>✕</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <View style={styles.newAlbumSection}>
        <Text style={styles.newAlbumLabel}>
          {query !== '' ? filtered.length + ' resultados' : 'Todos los albumes'}
        </Text>
        {filtered.map(album => (
          <View key={album.id} style={styles.searchResult}>
            <Text style={styles.searchResultEmoji}>{album.emoji}</Text>
            <View style={{flex: 1}}>
              <Text style={styles.searchResultName}>{album.name}</Text>
              <Text style={styles.searchResultMeta}>{album.photos} fotos - {album.date}</Text>
            </View>
            <View style={styles.searchResultBadge}>
              <Text style={styles.searchResultBadgeText}>{album.plan}</Text>
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function NotificationsScreen() {
  const notifs = [
    {id: '1', emoji: '📸', title: 'Maria subio 12 fotos', sub: 'Album Viaje Cartagena', time: '5 min', color: '#fbeaf0'},
    {id: '2', emoji: '💬', title: 'Pedro comento tu foto', sub: '"Que atardecer mas lindo!"', time: '1 h', color: '#eaf3de'},
    {id: '3', emoji: '👥', title: 'Ana se unio al album', sub: 'Ski Nevados 2025', time: '2 h', color: '#e6f1fb'},
    {id: '4', emoji: '📍', title: 'Fotos cerca tuyo', sub: '8 fotos del album a 300 m', time: '3 h', color: '#faeeda'},
    {id: '5', emoji: '📸', title: 'Luis subio 3 fotos', sub: 'Album Evento Corporativo', time: '5 h', color: '#fbeaf0'},
    {id: '6', emoji: '💬', title: 'Ana comento tu foto', sub: '"Me encanta esta!"', time: '8 h', color: '#eaf3de'},
    {id: '7', emoji: '👥', title: 'Juan se unio al album', sub: 'Evento Corporativo', time: 'Ayer', color: '#e6f1fb'},
  ];
  return (
    <ScrollView style={styles.container}>
      <View style={styles.uploadHeader}>
        <Text style={styles.uploadTitle}>Notificaciones</Text>
      </View>
      <View style={styles.filterRow}>
        <View style={[styles.filterChip, styles.filterChipOn]}><Text style={styles.filterChipTextOn}>Todas</Text></View>
        <View style={styles.filterChip}><Text style={styles.filterChipText}>Fotos</Text></View>
        <View style={styles.filterChip}><Text style={styles.filterChipText}>Comentarios</Text></View>
        <View style={styles.filterChip}><Text style={styles.filterChipText}>Geo</Text></View>
      </View>
      {notifs.map(n => (
        <View key={n.id} style={styles.notifItem}>
          <View style={[styles.notifIcon, {backgroundColor: n.color}]}>
            <Text style={{fontSize: 18}}>{n.emoji}</Text>
          </View>
          <View style={{flex: 1}}>
            <Text style={styles.notifTitle}>{n.title}</Text>
            <Text style={styles.notifSub}>{n.sub}</Text>
          </View>
          <Text style={styles.notifTime}>{n.time}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

function ProfileScreen({ navigation }) {
  const theme = useTheme();
  return (
    <ScrollView style={styles.container}>
      <View style={styles.profileHeader}>
        <TouchableOpacity style={styles.profileAvatar} onPress={() => navigation.navigate('EditProfile')}>
  <Text style={styles.profileAvatarText}>MA</Text>
</TouchableOpacity>
        <Text style={styles.profileName}>Maria Vargas</Text>
        <Text style={styles.profileEmail}>maria@email.com</Text>
        <View style={styles.profileBadge}>
          <Text style={styles.profileBadgeText}>Plan Free</Text>
        </View>
      </View>
      <View style={styles.configBlock}>
        <View style={styles.configRow}>
          <Text style={styles.configLabel}>Almacenamiento</Text>
          <Text style={styles.configVal}>2.1 GB / 5 GB</Text>
        </View>
        <View style={styles.configRow}>
          <Text style={styles.configLabel}>Albums activos</Text>
          <Text style={styles.configVal}>3 / 3</Text>
        </View>
        <View style={[styles.configRow, {borderBottomWidth: 0}]}>
          <Text style={styles.configLabel}>Miembro desde</Text>
          <Text style={styles.configVal}>Enero 2026</Text>
        </View>
      </View>
      <View style={styles.storageBarWrap}>
        <View style={styles.storageBarBg}>
          <View style={styles.storageBarFill} />
        </View>
        <Text style={styles.storageBarLabel}>2.1 GB de 5 GB usados</Text>
      </View>
      <TouchableOpacity style={styles.btnPrimary} onPress={() => navigation.navigate('Planes')}>
        <Text style={styles.btnText}>Ampliar a Premium</Text>
      </TouchableOpacity>
      <Text style={styles.sectionTitle}>Configuracion</Text>
      <View style={styles.configBlock}>
        <TouchableOpacity style={styles.configRow} onPress={() => navigation.navigate('NotifSettings')}>
          <Text style={styles.configLabel}>Notificaciones</Text>
          <Text style={{color: '#d4537e', fontSize: 16}}>›</Text>
        </TouchableOpacity>
        <View style={styles.configRow}>
          <Text style={styles.configLabel}>Modo oscuro</Text>
          <TouchableOpacity onPress={() => theme.toggle()} style={[styles.toggle, theme.dark && styles.toggleOn]}>
            <View style={[styles.toggleThumb, theme.dark && styles.toggleThumbOn]} />
          </TouchableOpacity>
        </View>
        <TouchableOpacity style={styles.configRow}>
          <Text style={styles.configLabel}>Privacidad</Text>
          <Text style={{color: '#d4537e', fontSize: 16}}>›</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.configRow, {borderBottomWidth: 0}]}>
          <Text style={styles.configLabel}>Ayuda</Text>
          <Text style={{color: '#d4537e', fontSize: 16}}>›</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity style={[styles.btnGhost, {marginTop: 8, marginBottom: 40}]} onPress={() => navigation.replace('Login')}>
        <Text style={[styles.btnGhostText, {color: 'rgba(200,50,50,0.7)'}]}>Cerrar sesion</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function OnboardingScreen({ navigation }) {
  const [page, setPage] = React.useState(0);
  const pages = [
    {
      emoji: '📸',
      title: 'Tus momentos,\norganizados solos',
      desc: 'alubum captura automaticamente las fotos de cada evento segun lugar, fecha y horario. Sin esfuerzo.',
      color: '#fbeaf0',
    },
    {
      emoji: '📍',
      title: 'Define la zona\ny el horario',
      desc: 'Dibuja un radio o poligono en el mapa. Solo las fotos tomadas dentro de tu zona se suben al album.',
      color: '#e6f1fb',
    },
    {
      emoji: '👥',
      title: 'Comparte con\ntus colaboradores',
      desc: 'Invita a familia, amigos o colegas. Todos aportan fotos al mismo album automaticamente.',
      color: '#eaf3de',
    },
    {
      emoji: '⭐',
      title: 'Elige el plan\nque necesitas',
      desc: 'Empieza gratis con 5 GB. Amplia a Premium para poligonos personalizados y modo offline.',
      color: '#faeeda',
    },
  ];

  const current = pages[page];
  const isLast = page === pages.length - 1;

  return (
    <View style={[styles.onboardingContainer, {backgroundColor: current.color}]}>
      <View style={styles.onboardingSkip}>
        <TouchableOpacity onPress={() => navigation.replace('Login')}>
          <Text style={styles.onboardingSkipText}>Saltar</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.onboardingContent}>
        <Text style={styles.onboardingEmoji}>{current.emoji}</Text>
        <Text style={styles.onboardingTitle}>{current.title}</Text>
        <Text style={styles.onboardingDesc}>{current.desc}</Text>
      </View>
      <View style={styles.onboardingDots}>
        {pages.map((_, i) => (
          <View key={i} style={[styles.onboardingDot, i === page && styles.onboardingDotActive]} />
        ))}
      </View>
      <View style={styles.onboardingActions}>
        {page > 0 && (
          <TouchableOpacity style={styles.onboardingBtnBack} onPress={() => setPage(page - 1)}>
            <Text style={styles.onboardingBtnBackText}>Atras</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.onboardingBtnNext, {flex: page > 0 ? 1 : undefined, width: page === 0 ? '100%' : undefined}]}
          onPress={() => isLast ? navigation.replace('Login') : setPage(page + 1)}>
          <Text style={styles.onboardingBtnNextText}>{isLast ? 'Comenzar' : 'Siguiente'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function LoginScreen({ navigation }) {
  return (
    <View style={styles.loginContainer}>
      <View style={styles.loginContent}>
        <Text style={styles.loginLogo}>alubum</Text>
        <Text style={styles.loginTagline}>Albums compartidos inteligentes</Text>
        <View style={styles.loginForm}>
          <View style={styles.inputWrap}>
            <Text style={styles.inputLabel}>Email</Text>
            <View style={styles.inputField}>
              <Text style={styles.inputPlaceholder}>tu@email.com</Text>
            </View>
          </View>
          <View style={styles.inputWrap}>
            <Text style={styles.inputLabel}>Contrasena</Text>
            <View style={styles.inputField}>
              <Text style={styles.inputPlaceholder}>••••••••</Text>
            </View>
          </View>
          <TouchableOpacity style={styles.loginBtn} onPress={() => navigation.replace('Main')}>
            <Text style={styles.loginBtnText}>Ingresar</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.loginBtnGhost} onPress={() => navigation.replace('Main')}>
            <Text style={styles.loginBtnGhostText}>Crear cuenta gratis</Text>
          </TouchableOpacity>
          <Text style={styles.loginOr}>o continua con</Text>
          <View style={styles.socialRow}>
            <TouchableOpacity style={styles.socialBtn} onPress={() => navigation.replace('Main')}>
              <Text style={styles.socialBtnText}>Apple</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.socialBtn} onPress={() => navigation.replace('Main')}>
              <Text style={styles.socialBtnText}>Google</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </View>
  );
}

function HomeTabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {backgroundColor: '#ffffff', borderTopColor: 'rgba(0,0,0,0.08)', height: 60},
        tabBarActiveTintColor: '#d4537e',
        tabBarInactiveTintColor: 'rgba(0,0,0,0.3)',
        tabBarLabelStyle: {fontSize: 11, marginBottom: 6},
      }}>
      <Tab.Screen name="Inicio" component={HomeStack} options={{tabBarIcon: () => <Text style={{fontSize: 20}}>🏠</Text>}} />
      <Tab.Screen name="Buscar" component={SearchScreen} options={{tabBarIcon: () => <Text style={{fontSize: 20}}>🔍</Text>}} />
      <Tab.Screen name="Subir" component={UploadScreen} options={{tabBarIcon: () => <Text style={{fontSize: 20}}>📤</Text>}} />
      <Tab.Screen name="Avisos" component={NotificationsScreen} options={{tabBarIcon: () => <Text style={{fontSize: 20}}>🔔</Text>}} />
      <Tab.Screen name="Perfil" component={ProfileScreen} options={{tabBarIcon: () => <Text style={{fontSize: 20}}>👤</Text>}} />
    </Tab.Navigator>
  );
}

function App() {
  const [dark, setDark] = React.useState(false);
  const theme = {dark, toggle: () => setDark(d => !d)};

  const bg = dark ? '#0e0d0b' : '#faf8f4';
  const card = dark ? '#1a1917' : '#ffffff';
  const cardAlt = dark ? '#1f1e1c' : '#f2efe9';
  const text = dark ? '#ffffff' : '#1a1917';
  const textMuted = dark ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.4)';
  const border = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
  const tabBar = dark ? '#111110' : '#ffffff';

  return (
    <ThemeContext.Provider value={theme}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{headerShown: false, animation: 'slide_from_right'}}>
          <Stack.Screen name="Onboarding" component={OnboardingScreen} />
          <Stack.Screen name="Login" component={LoginScreen} />
          <Stack.Screen name="Main" component={HomeTabs} />
        </Stack.Navigator>
      </NavigationContainer>
    </ThemeContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#faf8f4'},
  header: {alignItems: 'center', paddingTop: 70, paddingBottom: 28},
  logo: {fontSize: 42, fontWeight: '300', color: '#d4537e', letterSpacing: -1},
  tagline: {fontSize: 14, color: 'rgba(0,0,0,0.4)', marginTop: 6},
  statsRow: {flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginBottom: 24},
  statCard: {flex: 1, backgroundColor: '#f2efe9', borderRadius: 12, padding: 16},
  statLabel: {fontSize: 12, color: 'rgba(0,0,0,0.4)', marginBottom: 4},
  statVal: {fontSize: 28, fontWeight: '500', color: '#1a1917'},
  sectionTitle: {fontSize: 16, fontWeight: '500', color: '#1a1917', paddingHorizontal: 20, marginBottom: 12},
  albumCard: {flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#ffffff', marginHorizontal: 20, marginBottom: 10, borderRadius: 14, padding: 16, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.1)'},
  albumEmoji: {fontSize: 32},
  albumName: {fontSize: 15, fontWeight: '500', color: '#1a1917', marginBottom: 3},
  albumMeta: {fontSize: 12, color: 'rgba(0,0,0,0.4)'},
  btnPrimary: {backgroundColor: '#d4537e', marginHorizontal: 20, marginTop: 16, marginBottom: 20, padding: 16, borderRadius: 40, alignItems: 'center'},
  btnText: {color: 'white', fontSize: 15, fontWeight: '500'},
  btnGhost: {borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.2)', marginHorizontal: 20, marginTop: 12, marginBottom: 8, padding: 14, borderRadius: 40, alignItems: 'center'},
  btnGhostText: {color: 'rgba(0,0,0,0.5)', fontSize: 14},
  detailHeader: {paddingTop: 60, paddingHorizontal: 20, paddingBottom: 20},
  backBtn: {marginBottom: 12},
  backText: {fontSize: 16, color: '#d4537e'},
  detailTitle: {fontSize: 26, fontWeight: '500', color: '#1a1917', marginBottom: 6},
  detailMeta: {fontSize: 13, color: 'rgba(0,0,0,0.4)'},
  photoGrid: {flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 20, gap: 3, marginBottom: 24},
  photoCell: {width: '31%', aspectRatio: 1, backgroundColor: '#f2efe9', borderRadius: 8, alignItems: 'center', justifyContent: 'center'},
  collaboratorsRow: {flexDirection: 'row', paddingHorizontal: 20, gap: 10, marginBottom: 20},
  avatar: {width: 44, height: 44, borderRadius: 22, backgroundColor: '#fbeaf0', alignItems: 'center', justifyContent: 'center'},
  avatarText: {fontSize: 13, fontWeight: '500', color: '#d4537e'},
  avatarAdd: {backgroundColor: '#f2efe9', borderWidth: 1.5, borderColor: 'rgba(0,0,0,0.15)', borderStyle: 'dashed'},
  avatarAddText: {fontSize: 20, color: 'rgba(0,0,0,0.3)'},
  actionRow: {flexDirection: 'row', paddingHorizontal: 20, marginBottom: 40},
  uploadHeader: {paddingTop: 60, paddingHorizontal: 20, paddingBottom: 20},
  uploadTitle: {fontSize: 24, fontWeight: '500', color: '#1a1917'},
  configBlock: {backgroundColor: '#f2efe9', marginHorizontal: 20, borderRadius: 14, marginBottom: 16, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.08)'},
  configRow: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 0.5, borderBottomColor: 'rgba(0,0,0,0.06)'},
  configLabel: {fontSize: 13, color: 'rgba(0,0,0,0.5)'},
  configVal: {fontSize: 13, fontWeight: '500', color: '#1a1917'},
  toggle: {width: 44, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.15)', justifyContent: 'center', padding: 2},
  toggleOn: {backgroundColor: '#d4537e'},
  toggleThumb: {width: 20, height: 20, borderRadius: 10, backgroundColor: 'white'},
  toggleThumbOn: {alignSelf: 'flex-end'},
  progressWrap: {marginHorizontal: 20, marginBottom: 12},
  progressBg: {height: 6, borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.08)', overflow: 'hidden', marginBottom: 6},
  progressFill: {height: '100%', borderRadius: 3, backgroundColor: '#d4537e'},
  progressLabel: {fontSize: 12, color: 'rgba(0,0,0,0.4)', textAlign: 'center'},
  recentTitle: {fontSize: 15, fontWeight: '500', color: '#1a1917', paddingHorizontal: 20, marginBottom: 10},
  recentItem: {flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, marginBottom: 8, padding: 12, backgroundColor: '#ffffff', borderRadius: 10, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.06)'},
  recentEmoji: {fontSize: 24},
  recentName: {fontSize: 13, fontWeight: '500', color: '#1a1917', marginBottom: 2},
  recentMeta: {fontSize: 11, color: 'rgba(0,0,0,0.4)'},
  recentOk: {fontSize: 12, color: '#3B6D11', fontWeight: '500'},
  recentWarn: {fontSize: 12, color: '#854F0B', fontWeight: '500'},
  plansTitle: {fontSize: 28, fontWeight: '300', color: '#1a1917', textAlign: 'center', marginTop: 70, marginBottom: 28},
  planCard: {backgroundColor: '#ffffff', marginHorizontal: 20, marginBottom: 14, borderRadius: 16, padding: 24, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.08)'},
  planFeatured: {borderColor: '#d4537e', borderWidth: 1.5},
  planPopular: {fontSize: 11, color: '#d4537e', marginBottom: 8},
  planTier: {fontSize: 13, color: 'rgba(0,0,0,0.4)', marginBottom: 4},
  planPrice: {fontSize: 36, fontWeight: '300', color: '#1a1917', marginBottom: 8},
  planDesc: {fontSize: 13, color: 'rgba(0,0,0,0.5)', marginBottom: 4},
  mapArea: {backgroundColor: '#f2efe9', marginHorizontal: 20, borderRadius: 12, height: 200, position: 'relative', overflow: 'hidden', marginBottom: 12},
  mapGrid: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.06)'},
  mapPin: {position: 'absolute', alignItems: 'center'},
  pinBubble: {backgroundColor: '#ffffff', borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.15)', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4},
  pinText: {fontSize: 10, fontWeight: '500', color: '#1a1917'},
  pinDot: {width: 6, height: 6, borderRadius: 3, backgroundColor: '#d4537e', marginTop: 2},
  filterRow: {flexDirection: 'row', paddingHorizontal: 20, gap: 8, marginBottom: 16, flexWrap: 'wrap'},
  filterChip: {paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.15)', backgroundColor: '#ffffff'},
  filterChipOn: {backgroundColor: '#fbeaf0', borderColor: '#d4537e'},
  filterChipText: {fontSize: 12, color: 'rgba(0,0,0,0.4)'},
  filterChipTextOn: {fontSize: 12, color: '#d4537e', fontWeight: '500'},
  loginContainer: {flex: 1, backgroundColor: '#faf8f4', justifyContent: 'center'},
  loginContent: {paddingHorizontal: 28, paddingVertical: 40},
  loginLogo: {fontSize: 52, fontWeight: '300', color: '#d4537e', letterSpacing: -2, textAlign: 'center', marginBottom: 8},
  loginTagline: {fontSize: 14, color: 'rgba(0,0,0,0.4)', textAlign: 'center', marginBottom: 48},
  loginForm: {width: '100%'},
  inputWrap: {marginBottom: 16},
  inputLabel: {fontSize: 12, color: 'rgba(0,0,0,0.4)', marginBottom: 6},
  inputField: {backgroundColor: '#ffffff', borderRadius: 12, padding: 14, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.12)'},
  inputPlaceholder: {fontSize: 15, color: 'rgba(0,0,0,0.25)'},
  loginBtn: {backgroundColor: '#d4537e', borderRadius: 40, padding: 16, alignItems: 'center', marginTop: 8, marginBottom: 10},
  loginBtnText: {color: 'white', fontSize: 16, fontWeight: '500'},
  loginBtnGhost: {borderWidth: 1.5, borderColor: '#d4537e', borderRadius: 40, padding: 14, alignItems: 'center', marginBottom: 24},
  loginBtnGhostText: {color: '#d4537e', fontSize: 15, fontWeight: '500'},
  loginOr: {fontSize: 12, color: 'rgba(0,0,0,0.3)', textAlign: 'center', marginBottom: 16},
  socialRow: {flexDirection: 'row', gap: 10},
  socialBtn: {flex: 1, backgroundColor: '#ffffff', borderRadius: 12, padding: 13, alignItems: 'center', borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.1)'},
  socialBtnText: {color: 'rgba(0,0,0,0.5)', fontSize: 14},
  newAlbumSection: {paddingHorizontal: 20, marginBottom: 24},
  newAlbumLabel: {fontSize: 13, color: 'rgba(0,0,0,0.5)', marginBottom: 10},
  presetGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  presetCard: {width: '30%', backgroundColor: '#ffffff', borderRadius: 12, padding: 14, alignItems: 'center', borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.08)'},
  presetCardOn: {backgroundColor: '#fbeaf0', borderColor: '#d4537e'},
  presetEmoji: {fontSize: 26, marginBottom: 6},
  presetLabel: {fontSize: 11, color: 'rgba(0,0,0,0.4)', textAlign: 'center'},
  presetLabelOn: {color: '#d4537e', fontWeight: '500'},
  privacyRow: {flexDirection: 'row', gap: 10},
  privacyBtn: {flex: 1, padding: 12, borderRadius: 10, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.1)', alignItems: 'center', backgroundColor: '#ffffff'},
  privacyBtnOn: {backgroundColor: '#fbeaf0', borderColor: '#d4537e'},
  privacyBtnText: {fontSize: 13, color: 'rgba(0,0,0,0.4)'},
  privacyBtnTextOn: {color: '#d4537e', fontWeight: '500'},
  notifItem: {flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, marginBottom: 8, padding: 14, backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.06)'},
  notifIcon: {width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', flexShrink: 0},
  notifTitle: {fontSize: 13, fontWeight: '500', color: '#1a1917', marginBottom: 2},
  notifSub: {fontSize: 11, color: 'rgba(0,0,0,0.4)'},
  notifTime: {fontSize: 10, color: 'rgba(0,0,0,0.25)', flexShrink: 0},
  profileHeader: {alignItems: 'center', paddingTop: 70, paddingBottom: 28},
  profileAvatar: {width: 80, height: 80, borderRadius: 40, backgroundColor: '#fbeaf0', alignItems: 'center', justifyContent: 'center', marginBottom: 14, borderWidth: 2, borderColor: '#d4537e'},
  profileAvatarText: {fontSize: 28, fontWeight: '500', color: '#d4537e'},
  profileName: {fontSize: 22, fontWeight: '500', color: '#1a1917', marginBottom: 4},
  profileEmail: {fontSize: 14, color: 'rgba(0,0,0,0.4)', marginBottom: 12},
  profileBadge: {backgroundColor: '#f2efe9', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 4, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.1)'},
  profileBadgeText: {fontSize: 12, color: 'rgba(0,0,0,0.4)'},
  storageBarWrap: {paddingHorizontal: 20, marginBottom: 8},
  storageBarBg: {height: 6, borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.08)', overflow: 'hidden', marginBottom: 6},
  storageBarFill: {width: '42%', height: '100%', borderRadius: 3, backgroundColor: '#d4537e'},
  storageBarLabel: {fontSize: 12, color: 'rgba(0,0,0,0.3)', textAlign: 'center'},
  searchBox: {flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginBottom: 16, backgroundColor: '#ffffff', borderRadius: 12, padding: 12, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.1)'},
  searchIcon: {fontSize: 16},
  searchInputWrap: {flex: 1},
  searchPlaceholder: {fontSize: 14, color: 'rgba(0,0,0,0.3)'},
  recentSearch: {flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: 'rgba(0,0,0,0.06)'},
  recentSearchText: {flex: 1, fontSize: 14, color: '#1a1917'},
  searchResult: {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#ffffff', borderRadius: 12, padding: 14, marginBottom: 8, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.06)'},
  searchResultEmoji: {fontSize: 28},
  searchResultName: {fontSize: 14, fontWeight: '500', color: '#1a1917', marginBottom: 2},
  searchResultMeta: {fontSize: 12, color: 'rgba(0,0,0,0.4)'},
  searchResultBadge: {backgroundColor: '#f2efe9', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3},
  searchResultBadgeText: {fontSize: 10, color: 'rgba(0,0,0,0.4)'},
  photoDetailBig: {backgroundColor: '#f2efe9', marginHorizontal: 20, borderRadius: 16, height: 280, alignItems: 'center', justifyContent: 'center', marginBottom: 16},
  photoDetailEmoji: {fontSize: 100},
  photoDetailActions: {flexDirection: 'row', justifyContent: 'space-around', marginHorizontal: 20, marginBottom: 24, backgroundColor: '#ffffff', borderRadius: 14, padding: 16, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.06)'},
  photoActionBtn: {alignItems: 'center', gap: 4},
  photoActionEmoji: {fontSize: 22},
  photoActionText: {fontSize: 11, color: 'rgba(0,0,0,0.4)'},
  commentItem: {flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginBottom: 12, alignItems: 'flex-start'},
  commentAvatar: {width: 36, height: 36, borderRadius: 18, backgroundColor: '#fbeaf0', alignItems: 'center', justifyContent: 'center', flexShrink: 0},
  commentAvatarText: {fontSize: 12, fontWeight: '500', color: '#d4537e'},
  commentBubble: {backgroundColor: '#f2efe9', borderRadius: 12, padding: 10, marginBottom: 4},
  commentName: {fontSize: 12, fontWeight: '500', color: '#1a1917', marginBottom: 2},
  commentText: {fontSize: 13, color: '#1a1917'},
  commentTime: {fontSize: 10, color: 'rgba(0,0,0,0.3)', paddingLeft: 4},
  commentInputRow: {flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginTop: 8, marginBottom: 40, alignItems: 'center'},
  commentInputBox: {flex: 1, backgroundColor: '#ffffff', borderRadius: 20, padding: 10, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.1)'},
  commentSendBtn: {width: 36, height: 36, borderRadius: 18, backgroundColor: '#d4537e', alignItems: 'center', justifyContent: 'center'},
  notifSettingSection: {paddingHorizontal: 20, marginBottom: 20},
  notifSettingTitle: {fontSize: 12, fontWeight: '500', color: 'rgba(0,0,0,0.4)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8},
  notifSettingDesc: {fontSize: 11, color: 'rgba(0,0,0,0.35)', marginTop: 2},
  onboardingContainer: {flex: 1, paddingHorizontal: 28},
  onboardingSkip: {paddingTop: 60, alignItems: 'flex-end'},
  onboardingSkipText: {fontSize: 14, color: 'rgba(0,0,0,0.4)'},
  onboardingContent: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  onboardingEmoji: {fontSize: 90, marginBottom: 32},
  onboardingTitle: {fontSize: 32, fontWeight: '300', color: '#1a1917', textAlign: 'center', marginBottom: 16, lineHeight: 40},
  onboardingDesc: {fontSize: 16, color: 'rgba(0,0,0,0.5)', textAlign: 'center', lineHeight: 24},
  onboardingDots: {flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 24},
  onboardingDot: {width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.15)'},
  onboardingDotActive: {width: 24, backgroundColor: '#d4537e'},
  onboardingActions: {flexDirection: 'row', gap: 10, paddingBottom: 48},
  onboardingBtnBack: {paddingVertical: 16, paddingHorizontal: 24, borderRadius: 40, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.2)', alignItems: 'center'},
  onboardingBtnBackText: {fontSize: 15, color: 'rgba(0,0,0,0.5)'},
  onboardingBtnNext: {backgroundColor: '#d4537e', paddingVertical: 16, paddingHorizontal: 32, borderRadius: 40, alignItems: 'center'},
  onboardingBtnNextText: {fontSize: 15, fontWeight: '500', color: 'white'},
  inviteSearchBox: {flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginBottom: 16, backgroundColor: '#ffffff', borderRadius: 12, padding: 12, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.1)'},
  invitedWrap: {paddingHorizontal: 20, marginBottom: 16},
  invitedRow: {flexDirection: 'row'},
  invitedChip: {alignItems: 'center', marginRight: 12},
  invitedChipAvatar: {width: 44, height: 44, borderRadius: 22, backgroundColor: '#d4537e', alignItems: 'center', justifyContent: 'center', marginBottom: 4},
  invitedChipAvatarText: {fontSize: 14, fontWeight: '500', color: 'white'},
  invitedChipName: {fontSize: 10, color: 'rgba(0,0,0,0.5)'},
  invitedChipX: {fontSize: 9, color: 'rgba(0,0,0,0.3)'},
  inviteContact: {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#ffffff', borderRadius: 12, padding: 14, marginBottom: 8, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.06)'},
  inviteAvatar: {width: 44, height: 44, borderRadius: 22, backgroundColor: '#fbeaf0', alignItems: 'center', justifyContent: 'center'},
  inviteAvatarOn: {backgroundColor: '#d4537e'},
  inviteAvatarText: {fontSize: 14, fontWeight: '500', color: '#d4537e'},
  inviteCheck: {width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: 'rgba(0,0,0,0.15)', alignItems: 'center', justifyContent: 'center'},
  inviteCheckOn: {backgroundColor: '#d4537e', borderColor: '#d4537e'},
  inviteLinkBox: {flexDirection: 'row', alignItems: 'center', backgroundColor: '#ffffff', borderRadius: 12, padding: 14, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.08)', gap: 10},
  inviteLinkText: {flex: 1, fontSize: 12, color: 'rgba(0,0,0,0.4)'},
  inviteLinkCopy: {backgroundColor: '#d4537e', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6},
  inviteLinkCopyText: {fontSize: 12, fontWeight: '500', color: 'white'},
  editAvatarWrap: {alignItems: 'center', marginBottom: 28},
  editAvatar: {width: 90, height: 90, borderRadius: 45, backgroundColor: '#fbeaf0', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#d4537e', marginBottom: 12},
  editAvatarText: {fontSize: 32, fontWeight: '500', color: '#d4537e'},
  editAvatarBtn: {backgroundColor: '#fbeaf0', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 6, borderWidth: 0.5, borderColor: '#d4537e'},
  editAvatarBtnText: {fontSize: 13, color: '#d4537e', fontWeight: '500'},
  shareWarning: {backgroundColor: '#faeeda', borderRadius: 8, padding: 10, marginTop: 4},
  shareWarningText: {fontSize: 12, color: '#854F0B', textAlign: 'center'},
  shareGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 12},
  shareOption: {width: '22%', alignItems: 'center', gap: 6},
  shareOptionIcon: {width: 56, height: 56, borderRadius: 16, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.08)'},
  shareOptionLabel: {fontSize: 11, color: 'rgba(0,0,0,0.5)', textAlign: 'center'},
  chartWrap: {backgroundColor: '#ffffff', borderRadius: 14, padding: 16, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.06)'},
  chartBars: {flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 120, gap: 6},
  chartBarWrap: {flex: 1, alignItems: 'center', gap: 4},
  chartVal: {fontSize: 9, color: 'rgba(0,0,0,0.3)'},
  chartBarBg: {width: '100%', height: 80, backgroundColor: '#f2efe9', borderRadius: 4, justifyContent: 'flex-end', overflow: 'hidden'},
  chartBarFill: {width: '100%', backgroundColor: '#d4537e', borderRadius: 4},
  chartDay: {fontSize: 11, color: 'rgba(0,0,0,0.4)', fontWeight: '500'},
  statsContrib: {flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14},
  statsContribAvatar: {width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', flexShrink: 0},
  statsContribAvatarText: {fontSize: 13, fontWeight: '500'},
  statsContribHeader: {flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6},
  statsContribName: {fontSize: 13, fontWeight: '500', color: '#1a1917'},
  statsContribCount: {fontSize: 12, color: 'rgba(0,0,0,0.4)'},
  statsContribBarBg: {height: 5, borderRadius: 3, backgroundColor: '#f2efe9', overflow: 'hidden'},
  statsContribBarFill: {height: '100%', borderRadius: 3},
  statsLink: {marginTop: 8},
  statsLinkText: {fontSize: 13, color: '#d4537e'},
  geoCard: {backgroundColor: '#ffffff', marginHorizontal: 20, borderRadius: 14, padding: 16, marginBottom: 16, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.08)'},
  geoCardHeader: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12},
  geoCardTitle: {fontSize: 14, fontWeight: '500', color: '#1a1917'},
  geoCardBtn: {backgroundColor: '#d4537e', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6},
  geoCardBtnText: {fontSize: 12, color: 'white', fontWeight: '500'},
  geoStatusBadge: {borderRadius: 8, padding: 10, marginBottom: 8},
  geoStatusText: {fontSize: 13, fontWeight: '500', textAlign: 'center'},
  geoCoords: {flexDirection: 'row', justifyContent: 'space-around'},
  geoCoordsText: {fontSize: 11, color: 'rgba(0,0,0,0.4)', fontFamily: 'monospace'},
  stepIndicator: {flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 24},
  stepDot: {width: 10, height: 10, borderRadius: 5, backgroundColor: 'rgba(0,0,0,0.1)'},
  stepDotActive: {width: 24, backgroundColor: '#d4537e'},
  stepDotDone: {backgroundColor: '#d4537e', opacity: 0.4},
  mapFull: {height: 320, marginHorizontal: 20, borderRadius: 14, overflow: 'hidden', marginBottom: 12},
  mapControls: {flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginBottom: 12},
  mapControlBtn: {flex: 1, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#d4537e', alignItems: 'center'},
  mapControlBtnOn: {backgroundColor: '#d4537e'},
  mapControlBtnText: {fontSize: 13, color: '#d4537e', fontWeight: '500'},
  mapControlBtnClear: {padding: 10, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(0,0,0,0.15)', alignItems: 'center', paddingHorizontal: 16},
  mapControlBtnClearText: {fontSize: 13, color: 'rgba(0,0,0,0.4)'},
  durationBadge: {backgroundColor: '#fbeaf0', borderRadius: 10, padding: 12},
  durationText: {fontSize: 13, color: '#d4537e', textAlign: 'center'},
  textInput: {backgroundColor: '#ffffff', borderRadius: 12, padding: 14, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.12)', fontSize: 15, color: '#1a1917'},
});

registerRootComponent(App);