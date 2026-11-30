import { Injectable } from '@angular/core';
import { initializeApp, getApps } from 'firebase/app';
import {
  getFirestore, collection, addDoc, deleteDoc, doc, query, orderBy, onSnapshot, updateDoc, Firestore
} from 'firebase/firestore';
import { Observable } from 'rxjs';
import { Visit, VisitInput } from '../models/visit.model';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class VisitsService {
  private db: Firestore;

  constructor() {
    const app = getApps().length ? getApps()[0] : initializeApp(environment.firebase);
    this.db = getFirestore(app);
  }

  getVisits(): Observable<Visit[]> {
    return new Observable(observer => {
      const q = query(collection(this.db, 'visits'), orderBy('arrival', 'desc'));
      const unsubscribe = onSnapshot(q, snapshot => {
        observer.next(snapshot.docs.map(d => ({
          id: d.id,
          ...d.data(),
          createdAt: d.data()['createdAt']?.toDate?.() ?? undefined,
        })) as Visit[]);
      }, err => observer.error(err));
      return () => unsubscribe();
    });
  }

  async addVisit(input: VisitInput, addedBy: { name: string; uid: string }): Promise<void> {
    await addDoc(collection(this.db, 'visits'), {
      ...input,
      addedBy: addedBy.name,
      addedByUid: addedBy.uid,
      createdAt: new Date(),
    });
  }

  async updateVisit(id: string, input: VisitInput): Promise<void> {
    await updateDoc(doc(this.db, 'visits', id), { ...input });
  }

  async deleteVisit(id: string): Promise<void> {
    await deleteDoc(doc(this.db, 'visits', id));
  }
}
