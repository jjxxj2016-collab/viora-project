import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:agora_rtc_engine/agora_rtc_engine.dart';
import 'package:permission_handler/permission_handler.dart';

class RoomPage extends StatefulWidget {
  final String roomName;
  const RoomPage({super.key, required this.roomName});
  @override
  State<RoomPage> createState() => _RoomPageState();
}

class _RoomPageState extends State<RoomPage> {
  final FirebaseFirestore _firestore = FirebaseFirestore.instance;
  final FirebaseAuth _auth = FirebaseAuth.instance;
  late RtcEngine _engine;
  bool _isJoined = false;
  bool _isSpeakerOn = true;

  @override
  void initState() {
    super.initState();
    _initAgoraAndJoin();
  }

  Future<void> _initAgoraAndJoin() async {
    await [Permission.microphone].request();
    _engine = await createAgoraRtcEngine();
    await _engine.initialize(const RtcEngineContext(appId: "3a42fb2cb30646e4add16682fb8f8a7f"));
    await _engine.enableAudio();
    await _engine.joinChannel(
      token: '',
      channelId: widget.roomName,
      uid: 0,
      options: const ChannelMediaOptions(),
    );
    setState(() => _isJoined = true);
  }

  Future<void> _leaveAgoraChannel() async {
    await _engine.leaveChannel();
    await _engine.release();
    if (mounted) Navigator.pop(context);
  }

  void _toggleSpeaker() async {
    setState(() => _isSpeakerOn = !_isSpeakerOn);
    await _engine.setEnableSpeakerphone(_isSpeakerOn);
  }

  @override
  void dispose() {
    _leaveAgoraChannel();
    super.dispose();
  }

  @override
   @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF121212),
      appBar: AppBar(
        title: Text(widget.roomName),
        actions: [
          IconButton(
            icon: Icon(_isSpeakerOn ? Icons.volume_up : Icons.volume_down),
            onPressed: _toggleSpeaker,
          ),
          IconButton(
            icon: const Icon(Icons.logout, color: Colors.red),
            onPressed: _leaveAgoraChannel,
          ),
        ],
      ),
      body: GridView.builder(
        padding: const EdgeInsets.all(10),
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 4),
        itemCount: 8,
        itemBuilder: (context, index) {
          String micId = 'mic_${index + 1}';
          return StreamBuilder<DocumentSnapshot>(
            stream: _firestore.collection('rooms').doc(widget.roomName).collection('mics').doc(micId).snapshots(),
            builder: (context, snapshot) {
              bool hasUser = snapshot.hasData && snapshot.data!.exists;
              var data = hasUser ? snapshot.data!.data() as Map<String, dynamic> : null;
              String displayName = hasUser ? (data?['userName'] ?? "مشغول") : "فارغ";

              return GestureDetector(
                                onTap: () async {
                  final user = _auth.currentUser;
                  if (user == null) return;
                  final micRef = _firestore.collection('rooms').doc(widget.roomName).collection('mics').doc(micId);

                  if (hasUser) {
                    if (data?['userId'] == user.uid) {
                      await micRef.delete();
                      await _engine.muteLocalAudioStream(true);
                    }
                  } else {
                    final existingMics = await _firestore.collection('rooms')
                        .doc(widget.roomName).collection('mics')
                        .where('userId', isEqualTo: user.uid).get();
                    if (existingMics.docs.isEmpty) {
                      await micRef.set({
                        'userId': user.uid,
                        'userName': user.email ?? "مستخدم",
                        'timestamp': FieldValue.serverTimestamp()
                      });
                      await _engine.muteLocalAudioStream(false);
                    }
                  }
                },

                child: Container(
                  margin: const EdgeInsets.all(8),
                  decoration: BoxDecoration(shape: BoxShape.circle, color: hasUser ? Colors.red : Colors.grey),
                  child: Center(
                    child: Text(
                      displayName.length > 5 ? displayName.substring(0, 5) : displayName,
                      style: const TextStyle(color: Colors.white, fontSize: 10),
                    ),
                  ),
                ),
              );
            },
          );
        },
      ),
    );
  }
}