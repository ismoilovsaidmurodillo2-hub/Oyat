import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, SafeAreaView, ScrollView, Text, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import AsyncStorage from '@react-native-async-storage/async-storage';

const HOURS = [7, 9, 11, 13, 15, 17, 19, 21]; // эслатма соатлари
const DAYS = 30; // неча кунлик эслатма олдиндан қўйилади
const START = Date.UTC(2026, 11, 27) / 864e5; // 1-оят куни

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true,
    shouldPlaySound: true, shouldSetBadge: false,
  }),
});

// Ҳар кунга битта оят (1..6236)
const numberFor = (d) => {
  const day = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;
  return ((((day - START) % 6236) + 6236) % 6236) + 1;
};

async function getAyah(n) {
  const saved = await AsyncStorage.getItem('ayah' + n);
  if (saved) return JSON.parse(saved);
  const res = await fetch(
    `https://api.alquran.cloud/v1/ayah/${n}/editions/quran-uthmani,uz.sodik`
  );
  if (!res.ok) throw new Error('Сервер жавоб бермади');
  const { data } = await res.json();
  const ayah = {
    n,
    ar: data[0].text,
    uz: data[1].text,
    ref: `${data[0].surah.englishName}, ${data[0].surah.number}:${data[0].numberInSurah}`,
  };
  await AsyncStorage.setItem('ayah' + n, JSON.stringify(ayah));
  return ayah;
}

async function schedule() {
  await Notifications.setNotificationChannelAsync('oyat', {
    name: 'Кунлик оят',
    importance: Notifications.AndroidImportance.HIGH,
  });
  const { granted } = await Notifications.requestPermissionsAsync();
  if (!granted) return 'Эслатмага рухсат берилмаган. Телефон созламаларидан ёқинг.';

  const list = [];
  for (let i = 0; i < DAYS; i++) {
    const day = new Date();
    day.setDate(day.getDate() + i);
    let ayah;
    try {
      ayah = await getAyah(numberFor(day));
    } catch {
      break; // интернет узилса, юкланган кунларни барибир қўямиз
    }
    for (const hour of HOURS) {
      const date = new Date(day);
      date.setHours(hour, 0, 0, 0);
      if (date > new Date()) list.push({ date, ayah });
    }
  }
  if (!list.length) return 'Эслатма қўйилмади. Интернетни текширинг.';
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const { date, ayah } of list) {
    await Notifications.scheduleNotificationAsync({
      content: { title: `Кун ояти (${ayah.ref})`, body: `${ayah.ar}\n\n${ayah.uz}` },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date, channelId: 'oyat',
      },
    });
  }
  const days = new Set(list.map((x) => x.date.toDateString())).size;
  return `Эслатмалар ${days} кунга қўйилди. Иловани тез-тез очиб туринг.`;
}

const Button = ({ label, onPress }) => (
  <Pressable onPress={onPress} style={{ backgroundColor: '#14532d', padding: 14, borderRadius: 8, marginTop: 10 }}>
    <Text style={{ color: '#fff', fontSize: 17, textAlign: 'center' }}>{label}</Text>
  </Pressable>
);

// Битта оят: матни ва ўзининг алоҳида аудиоси
function AyahCard({ ayah, title, times, hidden, size, active, setActive }) {
  const player = useAudioPlayer(
    `https://cdn.islamic.network/quran/audio/192/ar.abdurrahmaansudais/${ayah.n}.mp3`
  );
  const audio = useAudioPlayerStatus(player);
  const left = useRef(0); // қолган такрорлар

  useEffect(() => {
    if (audio.didJustFinish && left.current > 1) {
      left.current -= 1;
      player.seekTo(0).then(() => player.play());
    }
  }, [audio.didJustFinish]);

  // Бошқа оят қўйилса, бунисини тўхтатамиз
  useEffect(() => {
    if (active !== ayah.n) {
      left.current = 0;
      player.pause();
    }
  }, [active]);

  const play = () => {
    setActive(ayah.n);
    left.current = times || Infinity;
    player.seekTo(0).then(() => player.play());
  };

  return (
    <View style={{ backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 18 }}>
      <Text style={{ color: '#14532d', fontSize: 16 }}>{title}: {ayah.ref}</Text>
      {hidden ? (
        <Text style={{ fontSize: 18, color: '#555', textAlign: 'center', marginVertical: 30 }}>
          Оятни ёддан айтинг, кейин матнни очиб текширинг.
        </Text>
      ) : (
        <View>
          <Text style={{ fontSize: size, lineHeight: size * 2, textAlign: 'right', writingDirection: 'rtl', marginVertical: 16 }}>
            {ayah.ar}
          </Text>
          <Text style={{ fontSize: size * 0.65, lineHeight: size }}>{ayah.uz}</Text>
        </View>
      )}
      <Button label="Тинглаш" onPress={play} />
      <Button label="Тўхтатиш" onPress={() => { left.current = 0; player.pause(); }} />
    </View>
  );
}

export default function App() {
  const [cards, setCards] = useState([]);
  const [status, setStatus] = useState('Юкланмоқда...');
  const [size, setSize] = useState(30);
  const [times, setTimes] = useState(3); // неча марта тинглаш (0 = тўхтовсиз)
  const [hidden, setHidden] = useState(false);
  const [back, setBack] = useState(0); // 0 = бугун
  const [active, setActive] = useState(null); // ҳозир ўқилаётган оят

  // n кун олдинги оят ва ундан олдингиси
  const show = async (n) => {
    const day = new Date();
    day.setDate(day.getDate() - n);
    const num = numberFor(day);
    const found = [];
    if (num > 1) found.push(await getAyah(num - 1));
    found.push(await getAyah(num));
    setActive(null);
    setCards(found);
    setBack(n);
  };

  const move = (n) => show(n).catch(() => setStatus('Интернетни текширинг.'));

  // Иккита юкланиш бир вақтда ишласа, эслатмалар такрорланиб қолади
  const busy = useRef(false);

  const load = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await show(0);
      setStatus(await schedule());
    } catch {
      setStatus('Интернетни текшириб, иловани қайта очинг.');
    } finally {
      busy.current = false;
    }
  };

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
    load();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && load());
    return () => sub.remove();
  }, []);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#f3f8f4' }}>
      <ScrollView contentContainerStyle={{ padding: 18, paddingTop: 60, paddingBottom: 60 }}>
        {cards.map((ayah, i) => (
          <AyahCard
            key={ayah.n}
            ayah={ayah}
            title={i < cards.length - 1 ? (back ? 'Аввалги оят' : 'Кечаги оят') : (back ? 'Кейинги оят' : 'Бугунги оят')}
            times={times}
            hidden={hidden}
            size={size}
            active={active}
            setActive={setActive}
          />
        ))}
        <Button
          label={`Такрор: ${times ? times + ' марта' : 'тўхтовсиз'}`}
          onPress={() => {
            const options = [1, 3, 7, 11, 0];
            setTimes(options[(options.indexOf(times) + 1) % options.length]);
          }}
        />
        <Button label={hidden ? 'Матнни очиш' : 'Матнни яшириш (ёддан айтиш)'} onPress={() => setHidden(!hidden)} />
        {back < numberFor(new Date()) - 2 && <Button label="Олдинги кунлар" onPress={() => move(back + 1)} />}
        {back > 0 && <Button label="Кейинги кунлар" onPress={() => move(back - 1)} />}
        <Button label="Ҳарфни катталаштириш" onPress={() => setSize(size >= 46 ? 26 : size + 4)} />
        <Text style={{ marginTop: 20, color: '#555' }}>{status}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
